import {
  isAdmissibleTranscript,
  TRANSCRIPT_TOO_SHORT_KEPT_MESSAGE,
  TRANSCRIPT_TOO_SHORT_MESSAGE,
  TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE,
} from './transcriptAdmission';
import * as Sentry from '@sentry/react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { hasCloudConsentForTake } from './transcriptionPreference';
import type { ReflectSubjectRef } from '../data/reflectSubject';
import { isExpectedGateRejection } from '../data/trial';
import { isSessionMismatch } from '../supabase/expectedCaller';
import { createEntryAudioUploadUrl, deleteEntryAudio } from '../supabase/journal';
import { withTimeout } from './recordingAsync';
import {
  deleteWav,
  persistNetworkAttempt,
  persistRemoveJob,
} from './transcriptionPersistence';
import {
  AUDIO_CLEANUP_TIMEOUT_MS,
  CONTEXT_READY_TIMEOUT_MS,
  SAVE_GATE_MESSAGE,
  UPLOAD_TIMEOUT_MS,
  queueRuntime,
} from './transcriptionQueueRuntime';
import {
  complete,
  defer as deferJob,
  enqueue,
  fail as failJob,
  isAlreadySubmitted,
  isDrainableBy,
  jobOwnershipAction,
  park as parkJob,
  resumeCandidates,
  startNext,
  storageObjectKey,
  subjectForJob,
  type JobOwnershipAction,
  type TranscriptionJob,
} from './transcriptionQueue';
import { ownerAfterMerge } from './mergedTakeOwners';
import {
  classifyTranscriptionFailure,
  retryDelayMs,
  shouldRetryTranscription,
} from './transcriptionRetryPolicy';
import { transcriptionSentryContext } from './transcription/transcribeDiagnostics';
import {
  TranscribeOwnershipMismatchError,
} from './transcription/cloudAssemblyAI';
import { shouldQueueForLater } from './transcriptionOfflineState';
import { isOnline } from './network';
import { shouldUseAsyncTranscription } from './transcription/asyncTranscriptionState';
import {
  TRANSCRIPTION_HANDLER_UNCONFIGURED,
  shouldDiscardUploadedAudio,
} from './audioCleanupPolicy';
import { normalizeRecordingError } from './recordingUtils';
import type { Transcriber } from './transcription/types';

let resolveActiveTranscriber: (() => Transcriber) | null = null;

export function setActiveTranscriberResolver(fn: () => Transcriber): void {
  resolveActiveTranscriber = fn;
}

function getActiveTranscriber(): Transcriber {
  if (!resolveActiveTranscriber) {
    throw new Error('Active transcriber resolver not configured');
  }
  return resolveActiveTranscriber();
}

/** Null when no callbacks are wired yet, which drains nothing — the safe direction. */
export function activeUid(): string | null {
  return queueRuntime.transcriptionCallbacks?.currentUid() ?? null;
}

/**
 * Whether a job's card may be written for the account that is active NOW.
 *
 * The drain awaits preparation, transcription and upload with no session held across them. If
 * the account changes while that work is in flight, its failure and offline callbacks would
 * put the previous account's card back into a journal store the auth subscription has just
 * cleared (GOO-556). The drain itself is already owner-safe via `isDrainableBy`; this closes the
 * same gap for the cards.
 *
 * Takes the owner from the caller rather than looking the job up. An earlier version looked it
 * up in `queueRuntime.persistedJobs` and let a missing job through, which a retry defeated: it awaits a
 * persist, a concurrent discard removes the job, and the lookup then found nothing and re-added
 * the previous account's card. Every caller already holds the job it is reporting on.
 *
 * The owner resolves through the merged-owner list (GOO-526). A caller can hold a copy stamped
 * before a proven merge re-owned the take: the worker's copy of the job it held during the merge,
 * or the owner a discard captured before it. The take is the live account's now, and so is its card.
 * Only the card: the drain's ownership checks and every submit keep the job's own `uid`.
 */
function cardBelongsToActiveSession(ownerUid: TranscriptionJob['uid']): boolean {
  return isDrainableBy({ uid: ownerAfterMerge(ownerUid, queueRuntime.mergedOwners) }, activeUid());
}

/** Re-check ownership after a long await; see jobOwnershipAction. */
function ownershipBeforeSubmit(job: TranscriptionJob): JobOwnershipAction {
  return jobOwnershipAction(job.uid, activeUid());
}

/**
 * Apply a post-await ownership decision. Mutates queueRuntime.queueState when the job must be parked or
 * deferred instead of submitted under the wrong account.
 */
function guardOwnershipBeforeSubmit(job: TranscriptionJob): 'proceed' | 'parked' | 'deferred' {
  const action = ownershipBeforeSubmit(job);
  if (action === 'defer') {
    queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
    return 'deferred';
  }
  if (action === 'park') {
    queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
    return 'parked';
  }
  return 'proceed';
}

export function notifyPending(
  jobId: string,
  durationSec: number,
  promptId: string | null,
  createdAt: number,
  ownerUid: TranscriptionJob['uid'],
  status: 'transcribing' | 'consent' = 'transcribing',
): void {
  const cb = queueRuntime.transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(ownerUid)) return;
  try {
    cb.onPending(jobId, durationSec, promptId, createdAt, status);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onPending' } });
  }
}

export function notifyFailed(jobId: string, error: string, ownerUid: TranscriptionJob['uid']): void {
  const cb = queueRuntime.transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(ownerUid)) return;
  try {
    cb.onFailed(jobId, error);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onFailed' } });
  }
}

function notifyOffline(jobId: string, ownerUid: TranscriptionJob['uid']): void {
  const cb = queueRuntime.transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(ownerUid)) return;
  try {
    cb.onOffline(jobId);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onOffline' } });
  }
}

async function notifyTranscribed(
  text: string,
  durationSec: number,
  promptId: string | null,
  jobId: string,
  clientKey: string,
  subject: ReflectSubjectRef | null,
  ownerUid: string | null,
): Promise<void> {
  const cb = queueRuntime.transcriptionCallbacks;
  // No callback ⇒ nothing can save this yet. Reject so the worker retains the
  // WAV + persisted meta and the job auto-retries on the next launch (once a
  // callback is wired), rather than being silently dropped.
  if (!cb) throw new Error('Transcription handler not configured');
  await cb.onTranscribed(text, durationSec, promptId, jobId, clientKey, subject, ownerUid);
}

async function notifyAudioUploaded(
  storagePath: string,
  durationSec: number,
  promptId: string | null,
  jobId: string,
  subject: ReflectSubjectRef | null,
  ownerUid: string | null,
): Promise<void> {
  const cb = queueRuntime.transcriptionCallbacks;
  // Same reasoning as notifyTranscribed: no callback ⇒ reject so the WAV +
  // persisted meta are retained and the job auto-retries once wired, instead of
  // silently dropping a long cloud take. Thrown with the shared constant because
  // shouldDiscardUploadedAudio matches on it — this rejection happens before any
  // RPC is issued, so it's one of the cases where deleting the object is safe.
  if (!cb) throw new Error(TRANSCRIPTION_HANDLER_UNCONFIGURED);
  await cb.onAudioUploaded(storagePath, durationSec, promptId, jobId, subject, ownerUid);
}

async function notifyAlreadySubmitted(
  jobId: string,
  ownerUid: TranscriptionJob['uid'],
): Promise<void> {
  const cb = queueRuntime.transcriptionCallbacks;
  if (!cb || !cardBelongsToActiveSession(ownerUid)) return;
  try {
    await cb.onAlreadySubmitted(jobId);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'onAlreadySubmitted' } });
  }
}

/**
 * A job whose submit RPC already succeeded but queue cleanup did not finish.
 * Resolve the pending card and drop the WAV without re-transcribing or re-submitting.
 */
async function completeSubmittedJob(job: TranscriptionJob): Promise<void> {
  // Awaited, because onAlreadySubmitted reloads entries BEFORE dropping the pending
  // card — the resolve-after-insert ordering onTranscribed and onAudioUploaded already
  // follow. The dominant path here is a relaunch after a kill, where the store starts
  // empty (no persist middleware): resolving the card first would take the pending row
  // away with nothing yet in its place, so the take would blink out of the feed.
  await notifyAlreadySubmitted(job.jobId, job.uid);
  queueRuntime.queueState = complete(queueRuntime.queueState, job.jobId);
  await persistRemoveJob(job.jobId);
  await deleteWav(job.wavUri);
}

/**
 * Delete a just-uploaded `entry-audio` object after the admit that was supposed
 * to claim it failed. Callers MUST gate this on `shouldDiscardUploadedAudio` —
 * it is only safe for failures that prove no entry was admitted (gate
 * rejection, a server rejection raised before the entries insert, no callback
 * wired), never for a timeout or dropped connection whose outcome is unknown.
 *
 * Without this the WAV sits in the private bucket with no entry pointing at it
 * and no worker that will ever collect it — the bucket's residency contract is
 * "transient until the worker hands the audio to the provider", which only
 * holds for objects an admitted entry references. Orphans would otherwise
 * persist indefinitely.
 *
 * STRICTLY best-effort: bounded, and every failure is swallowed after a Sentry
 * report. The caller rethrows the ORIGINAL admit error immediately after, so a
 * cleanup problem can never mask or replace the real reason the job failed, and
 * the job still lands in the existing failure path with its local WAV +
 * persisted meta retained for Retry. Retry re-uploads to the SAME object key
 * (`storageObjectKey` is stable per job), so deleting here costs a retry
 * nothing.
 */
async function discardUploadedAudio(storagePath: string): Promise<void> {
  try {
    await withTimeout(
      deleteEntryAudio(storagePath),
      AUDIO_CLEANUP_TIMEOUT_MS,
      'Audio cleanup timed out.',
    );
  } catch (e) {
    if (__DEV__) {
      console.error('[goodparts] orphaned entry-audio cleanup failed:', {
        storagePath,
        message: (e as Error)?.message ?? String(e),
      });
    }
    // Worth knowing about — a failed cleanup means audio at rest with no entry
    // — but never worth failing the job over, so it stops here.
    Sentry.captureException(e, { tags: { flow: 'discardUploadedAudio' } });
  }
}

/**
 * PUT a job's completed WAV straight from disk to a signed Storage upload URL
 * via `expo-file-system`'s native `uploadAsync` (BINARY_CONTENT): on both iOS
 * (`URLSessionUploadTask(fromFile:)`) and Android (OkHttp `File.asRequestBody`)
 * this streams the file from disk to the network entirely on the native side —
 * the bytes are NEVER read into the JS heap.
 *
 * This replaces an earlier implementation that read the WAV into a base64
 * string (`FileSystem.readAsStringAsync`) and decoded it to a `Uint8Array`
 * before handing it to supabase-js's `upload()`. For a 30-minute take (the cap
 * this feature exists to support) that held a ~76 MB base64 JS string AND a
 * ~57 MB byte array alive simultaneously — real OOM risk on mid-range Android,
 * on exactly the long recordings the async-upload path exists to serve.
 *
 * Resolves false, having sent nothing, when `isDiscarded` is true after the size probe. That is
 * the last await before the audio leaves the device, so a discard confirmed while the target was
 * being minted or the file probed stops the upload before it starts.
 */
async function uploadWavFile(signedUrl: string, wavUri: string, isDiscarded: () => boolean): Promise<boolean> {
  // Cheap metadata-only equivalent of the old `bytes.length === 0` guard — a
  // size probe, not a read, so it doesn't reintroduce a heap load. Guards a
  // missing/empty WAV (e.g. concurrent cleanup) rather than uploading garbage.
  const info = await FileSystem.getInfoAsync(wavUri);
  if (!info.exists || info.size === 0) {
    throw new Error('Cannot upload empty audio');
  }
  if (isDiscarded()) return false;
  const result = await FileSystem.uploadAsync(signedUrl, wavUri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'Content-Type': 'audio/wav' },
  });
  // The signed-upload endpoint resolves (doesn't reject) on a non-2xx same as
  // the model-download HTTP gate above — a non-2xx status must be treated as a
  // failed upload so it falls into the SAME retain-WAV/retry path as a thrown
  // network error, not silently treated as success.
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Audio upload failed (HTTP ${result.status}).`);
  }
  return true;
}

/**
 * expo-network resolves its native module at import-eval time, so a static import
 * takes the bundle down when the module is absent (see useNetworkStatus). Lazy-require
 * inside try/catch so a missing module degrades to "assume online" instead of wedging
 * the queue as permanently-offline.
 */
export function loadNetwork(): typeof import('expo-network') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-network');
  } catch {
    return null;
  }
}

/**
 * Best-effort connectivity check for the background worker. Defaults to ONLINE when
 * expo-network is unavailable or the probe throws, so a missing module can never queue
 * every take offline forever (it degrades to the pre-existing fail-on-upload path).
 */
async function isOnlineNow(): Promise<boolean> {
  const Network = loadNetwork();
  if (!Network) return true;
  try {
    return isOnline(await Network.getNetworkStateAsync());
  } catch {
    return true;
  }
}

function registerReconnectDrain(): void {
  if (queueRuntime.reconnectSub) return; // already waiting for reconnect
  const Network = loadNetwork();
  if (!Network) return;
  queueRuntime.reconnectSub = Network.addNetworkStateListener((state) => {
    if (!isOnline(state)) return;
    if (queueRuntime.reconnectSub) {
      queueRuntime.reconnectSub.remove();
      queueRuntime.reconnectSub = null;
    }
    void drainTranscriptions();
  });
}

/**
 * Wake the worker after a network failure's backoff.
 *
 * Deliberately separate from {@link registerReconnectDrain}, which only fires on a
 * connectivity TRANSITION and so never fires for a failure that happened while the
 * device stayed nominally online — the exact shape of GOODPARTS-IOS-16, where the
 * request never left the device but the network never went down.
 *
 * The newest request wins, replacing any timer already pending. Keeping the first
 * instead would break the backoff whenever the two recoveries interleave: a reconnect
 * re-drain that fails again asks for the LONGER next delay, and an earlier timer still
 * standing would fire well before it — spending the whole budget in a few seconds when
 * the point of the budget is to span the ~22 second recovery seen in production.
 * Only one job is ever waiting (the drain breaks after deferring), so the most recent
 * request is always the most current view of that job's remaining budget.
 */
function scheduleTranscriptionRetry(delayMs: number): void {
  if (queueRuntime.retryTimer) clearTimeout(queueRuntime.retryTimer);
  queueRuntime.retryTimer = setTimeout(() => {
    queueRuntime.retryTimer = null;
    void drainTranscriptions();
  }, delayMs);
}

/** Hold a job for the worker. The signal is aborted when a discard is confirmed on it. */
function holdWorkerJob(jobId: string): AbortSignal {
  let release!: () => void;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const controller = new AbortController();
  queueRuntime.workerJob = { jobId, released, release, controller };
  return controller.signal;
}

/**
 * Abort the held job's signal when it is this take. The cloud engine passes the signal to its
 * request, so a take discarded before the send is not sent, and a request already in flight is
 * dropped instead of the discard waiting on it (a stalled request has no timeout of its own).
 */
export function abortWorkerJob(jobId: string): void {
  if (queueRuntime.workerJob?.jobId === jobId) queueRuntime.workerJob.controller.abort();
}

function releaseWorkerJob(): void {
  const held = queueRuntime.workerJob;
  queueRuntime.workerJob = null;
  held?.release();
}

export function workerReleased(jobId: string): Promise<void> {
  return queueRuntime.workerJob?.jobId === jobId ? queueRuntime.workerJob.released : Promise.resolve();
}

/**
 * Re-queue the takes the drain parked for want of consent (GOO-654), after a consent write. Only the
 * live account's, and never one being discarded or held by the worker (see resumeCandidates); the
 * rest stay remembered for a later grant, and a session resume re-checks them regardless. The drain
 * asks again, so a grant that does not cover a take parks it again rather than sending it.
 */
export async function resumeConsentWaitingTakes(): Promise<void> {
  const uid = activeUid();
  if (!uid || queueRuntime.consentWaiting.size === 0) return;
  const heldJobId = queueRuntime.workerJob?.jobId ?? null;
  const resumed = resumeCandidates(queueRuntime.persistedJobs, uid, queueRuntime.discardsInFlight, heldJobId).filter((job) =>
    queueRuntime.consentWaiting.has(job.jobId),
  );
  if (resumed.length === 0) return;
  const resumedIds = new Set(resumed.map((job) => job.jobId));
  queueRuntime.consentWaiting = new Set([...queueRuntime.consentWaiting].filter((jobId) => !resumedIds.has(jobId)));
  for (const job of resumed) {
    notifyPending(job.jobId, job.durationSec, job.promptId, job.createdAt, job.uid);
    queueRuntime.queueState = enqueue(queueRuntime.queueState, job);
  }
  void drainTranscriptions();
}

/** What the drain loop should do after one job iteration finishes. */
type DrainIteration = 'continue' | 'break';

function drainStepForOwnership(job: TranscriptionJob): 'proceed' | DrainIteration {
  const ownership = guardOwnershipBeforeSubmit(job);
  if (ownership === 'deferred') return 'break';
  if (ownership === 'parked') return 'continue';
  return 'proceed';
}

function sessionGateForJob(job: TranscriptionJob): { uid: string } | DrainIteration {
  const uid = activeUid();
  if (!uid) {
    queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
    return 'break';
  }
  if (!isDrainableBy(job, uid)) {
    queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  return { uid };
}

async function processAlreadySubmittedJob(job: TranscriptionJob): Promise<DrainIteration> {
  const ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  try {
    await completeSubmittedJob(job);
  } catch (e) {
    if (__DEV__) {
      console.error('[goodparts] submitted-job cleanup failed:', {
        jobId: job.jobId,
        message: (e as Error)?.message ?? String(e),
      });
    }
    Sentry.captureException(e, { tags: { flow: 'completeSubmittedJob' } });
    notifyFailed(job.jobId, 'Could not finish saving. Please try again.', job.uid);
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  }
  return 'continue';
}

async function cloudConsentGate(job: TranscriptionJob, transcriber: Transcriber): Promise<DrainIteration | 'proceed'> {
  if (transcriber.id !== 'cloudAssemblyAI') return 'proceed';
  const consented = await hasCloudConsentForTake(job);
  const ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  if (!consented) {
    Sentry.addBreadcrumb({
      category: 'transcription',
      level: 'info',
      message: 'take waiting for cloud consent',
      data: { jobId: job.jobId },
    });
    notifyPending(job.jobId, job.durationSec, job.promptId, job.createdAt, job.uid, 'consent');
    queueRuntime.consentWaiting = new Set([...queueRuntime.consentWaiting, job.jobId]);
    queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  return 'proceed';
}

async function cloudOfflineGate(job: TranscriptionJob, transcriber: Transcriber): Promise<DrainIteration | 'proceed'> {
  if (
    transcriber.id !== 'cloudAssemblyAI' ||
    !shouldQueueForLater({ engine: 'cloudAssemblyAI', online: await isOnlineNow() })
  ) {
    return 'proceed';
  }
  notifyOffline(job.jobId, job.uid);
  queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
  registerReconnectDrain();
  return 'break';
}

async function prepareTranscriber(job: TranscriptionJob, transcriber: Transcriber): Promise<DrainIteration | 'proceed'> {
  let ready = true;
  try {
    await withTimeout(
      transcriber.prepare(),
      CONTEXT_READY_TIMEOUT_MS,
      'Could not start transcription. Please try again.',
    );
  } catch {
    ready = false;
  }
  if (!ready) {
    notifyFailed(job.jobId, 'Could not start transcription. Please try again.', job.uid);
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  return 'proceed';
}

async function runAsyncCloudUpload(job: TranscriptionJob, uid: string): Promise<DrainIteration> {
  let ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  const path = await withTimeout(
    (async () => {
      const target = await createEntryAudioUploadUrl(storageObjectKey(job), uid);
      const sent = await uploadWavFile(
        target.signedUrl,
        job.wavUri,
        () => queueRuntime.discardsInFlight.has(job.jobId),
      );
      return sent ? target.path : null;
    })(),
    UPLOAD_TIMEOUT_MS,
    'Upload timed out. Please try again.',
  );
  if (path === null || queueRuntime.discardsInFlight.has(job.jobId)) {
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  try {
    await notifyAudioUploaded(path, job.durationSec, job.promptId, job.jobId, subjectForJob(job), uid);
  } catch (e) {
    if (shouldDiscardUploadedAudio(e)) {
      await discardUploadedAudio(path);
    }
    throw e;
  }
  queueRuntime.queueState = complete(queueRuntime.queueState, job.jobId);
  await persistRemoveJob(job.jobId);
  await deleteWav(job.wavUri);
  return 'continue';
}

async function purgeInadmissibleTranscript(job: TranscriptionJob): Promise<DrainIteration> {
  const thinOwnership = drainStepForOwnership(job);
  if (thinOwnership !== 'proceed') return thinOwnership;
  const wavGone = await deleteWav(job.wavUri);
  const recordGone = wavGone ? await persistRemoveJob(job.jobId) : false;
  queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  notifyFailed(
    job.jobId,
    wavGone
      ? recordGone
        ? TRANSCRIPT_TOO_SHORT_MESSAGE
        : TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE
      : TRANSCRIPT_TOO_SHORT_KEPT_MESSAGE,
    job.uid,
  );
  return 'continue';
}

async function submitLocalTranscript(
  job: TranscriptionJob,
  uid: string,
  text: string,
): Promise<DrainIteration> {
  const ownership = drainStepForOwnership(job);
  if (ownership !== 'proceed') return ownership;
  await notifyTranscribed(
    text,
    job.durationSec,
    job.promptId,
    job.jobId,
    storageObjectKey(job),
    subjectForJob(job),
    uid,
  );
  queueRuntime.queueState = complete(queueRuntime.queueState, job.jobId);
  await persistRemoveJob(job.jobId);
  await deleteWav(job.wavUri);
  return 'continue';
}

async function runLocalTranscription(
  job: TranscriptionJob,
  uid: string,
  transcriber: Transcriber,
  discardSignal: AbortSignal,
): Promise<DrainIteration> {
  const text = await transcriber.transcribe(job.wavUri, {
    language: 'en',
    signal: discardSignal,
    expectedUid: uid,
  });
  if (queueRuntime.discardsInFlight.has(job.jobId)) {
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  if (!isAdmissibleTranscript(text)) {
    return purgeInadmissibleTranscript(job);
  }
  return submitLocalTranscript(job, uid, text);
}

async function handleTranscriptionFailure(job: TranscriptionJob, e: unknown): Promise<DrainIteration> {
  if (queueRuntime.discardsInFlight.has(job.jobId)) {
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  if (e instanceof TranscribeOwnershipMismatchError) {
    const ownership = drainStepForOwnership(job);
    if (ownership !== 'proceed') return ownership;
    queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  const gated = isExpectedGateRejection(e);
  if (__DEV__) {
    console.error('[goodparts] background transcription failed:', {
      jobId: job.jobId,
      message: (e as Error)?.message ?? String(e),
    });
  }
  const kind = classifyTranscriptionFailure(e, gated);
  const attempts = (job.networkAttempts ?? 0) + 1;
  if (shouldRetryTranscription(kind, attempts)) {
    Sentry.addBreadcrumb({
      category: 'transcription',
      level: 'info',
      message: 'retrying a network-shaped transcription failure',
      data: { jobId: job.jobId, attempts },
    });
    await persistNetworkAttempt(job.jobId, attempts);
    if (queueRuntime.discardsInFlight.has(job.jobId)) {
      queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
      return 'continue';
    }
    queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
    registerReconnectDrain();
    scheduleTranscriptionRetry(retryDelayMs(attempts));
    return 'break';
  }
  if (!gated && !isSessionMismatch(e)) {
    const context = transcriptionSentryContext(e);
    Sentry.captureException(e, {
      tags: { flow: 'drainTranscriptions', ...context.tags },
      extra: context.extra,
    });
  }
  notifyFailed(
    job.jobId,
    gated ? SAVE_GATE_MESSAGE : normalizeRecordingError(e, 'Transcription failed'),
    job.uid,
  );
  queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
  return 'continue';
}

async function runTranscriptionAttempt(
  job: TranscriptionJob,
  uid: string,
  transcriber: Transcriber,
  discardSignal: AbortSignal,
): Promise<DrainIteration> {
  if (queueRuntime.discardsInFlight.has(job.jobId)) {
    queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }
  try {
    if (
      shouldUseAsyncTranscription({
        engine: transcriber.id,
        durationSec: job.durationSec,
      })
    ) {
      return await runAsyncCloudUpload(job, uid);
    }
    return await runLocalTranscription(job, uid, transcriber, discardSignal);
  } catch (e) {
    return handleTranscriptionFailure(job, e);
  }
}

async function resolveTranscriberForJob(job: TranscriptionJob): Promise<{ transcriber: Transcriber } | DrainIteration> {
  let transcriber = getActiveTranscriber();
  const gatedTranscriberId = transcriber.id;

  const consent = await cloudConsentGate(job, transcriber);
  if (consent !== 'proceed') return consent;

  const offline = await cloudOfflineGate(job, transcriber);
  if (offline !== 'proceed') return offline;

  transcriber = getActiveTranscriber();
  if (transcriber.id !== gatedTranscriberId) {
    queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
    return 'continue';
  }

  const prepared = await prepareTranscriber(job, transcriber);
  if (prepared !== 'proceed') return prepared;

  return { transcriber };
}

async function processDrainJob(job: TranscriptionJob, discardSignal: AbortSignal): Promise<DrainIteration> {
  const session = sessionGateForJob(job);
  if (session === 'continue' || session === 'break') return session;
  const { uid } = session;

  if (isAlreadySubmitted(job)) {
    return processAlreadySubmittedJob(job);
  }

  const resolved = await resolveTranscriberForJob(job);
  if (resolved === 'continue' || resolved === 'break') return resolved;

  return runTranscriptionAttempt(job, uid, resolved.transcriber, discardSignal);
}

/**
 * Single-flight background worker. Drains the FIFO, transcribing one job at a
 * time on whisper's one context. On success: save the entry, drop the job +
 * WAV. On failure (transcribe error / timeout / no-speech / save): retain the
 * WAV + persisted meta for Retry / relaunch. Re-entrant callers (enqueue, Retry,
 * startup) no-op while a drain is running; the loop picks up jobs added
 * mid-flight because it re-reads `queueRuntime.queueState` each iteration.
 */
export async function drainTranscriptions(): Promise<void> {
  if (queueRuntime.transcribeInFlight) return;
  queueRuntime.transcribeInFlight = true;
  try {
    for (;;) {
      // Every way out of an iteration comes back here or reaches the finally below, so these two
      // releases cover each `continue` and `break` without one per exit.
      releaseWorkerJob();
      const next = startNext(queueRuntime.queueState);
      queueRuntime.queueState = next.state;
      const job = next.job;
      if (!job) break;
      const discardSignal = holdWorkerJob(job.jobId);
      const iteration = await processDrainJob(job, discardSignal);
      if (iteration === 'break') break;
    }
  } finally {
    releaseWorkerJob();
    queueRuntime.transcribeInFlight = false;
  }
}
