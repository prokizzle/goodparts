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

      // "No session yet" and "not this session's job" are different conditions and must
      // not share a branch. Parking is TERMINAL for this process — a parked job leaves the
      // runtime queue and nothing re-enqueues it until the next launch — so parking on a
      // merely-unknown uid would strand every queued take on every cold start, since the
      // startup sweep runs on mount before auth bootstrap has resolved a uid.
      const uid = activeUid();
      if (!uid) {
        // Defer: keep the job in the queue and stop the pass. No job can drain without a
        // session, so there is nothing further to try. resumeTranscriptionForSession()
        // re-kicks this once a uid exists.
        queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
        break;
      }
      if (!isDrainableBy(job, uid)) {
        // Known to belong to someone else: admitting it would file a prior user's audio
        // under the current account. Parked, not failed — WAV and persisted record kept,
        // no error card — and drainable again if that account returns, or once a proven
        // merge re-owns it to the account that is live (adoptMergedTakes). Parking also takes
        // it out of the runtime queue, without which the drain would meet it at the head
        // and loop on it forever.
        queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
        continue;
      }

      // This captured uid equals the take's owner after the gate above. Keep using it
      // across awaits; a later session read must never become the upload/submit owner.
      if (isAlreadySubmitted(job)) {
        const ownership = guardOwnershipBeforeSubmit(job);
        if (ownership === 'deferred') break;
        if (ownership === 'parked') continue;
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
        continue;
      }

      // Active transcriber must be ready before we hand it the job. Routed
      // through the Transcriber port (not the whisper-specific ensureContext())
      // so a cloud-active build never touches the whisper model here. Normally
      // already prepared by the recording that produced this job; on relaunch
      // it may not be initialized yet, so lazily prepare it (bounded) so
      // rehydrated survivors auto-transcribe rather than instantly failing. For
      // whisper, prepare() IS ensureContext() and already short-circuits
      // instantly once the context is cached in memory, so this is
      // behavior-identical to the previous ad-hoc context-variable fast path.
      // Resolved once for the gates below, and again below the gates: `let`, not `const`, because
      // the consent-gate await can complete a preference hydration that was still in flight when
      // this iteration started, and the object used to prepare()/transcribe() must reflect it
      // rather than whatever the selector returned before hydration landed. Unreachable today
      // (activeTranscriberId() ignores the stored choice entirely while
      // ON_DEVICE_TRANSCRIPTION_SELECTABLE is false — see registry.ts), but the two resolutions
      // keep this correct once that flag flips on.
      let transcriber = getActiveTranscriber();
      // The id the gates below evaluate. Compared against the re-resolution after the gates: if a
      // hydration lands mid-await and flips the active engine, `transcriber` at that point would be
      // an engine the gates never ran against — an on-device grant (or no grant needed at all)
      // would silently authorize a cloud upload. Comparing ids, not object identity, is the whole
      // point: it is exactly the engine identity the consent/offline checks reasoned about.
      const gatedTranscriberId = transcriber.id;

      // Consent gate (GOO-654): nothing goes to the cloud engine unless the take's owner holds
      // consent for the CURRENT disclosure. A bumped CLOUD_CONSENT_VERSION leaves every take queued
      // before the update without it. Such a take waits, like an offline one, rather than failing:
      // parked (WAV, record and retry budget untouched, card invites consent) and remembered, so the
      // next consent write re-queues it (resumeConsentWaitingTakes). Parking also takes it out of
      // the runtime queue, so the drain checks it once per pass rather than looping on it.
      // Relaunch and Retry reach this without the recording UI, where the prompt lives; the prompt
      // also opens from the waiting card, and accepting it drains the take.
      if (transcriber.id === 'cloudAssemblyAI') {
        const consented = await hasCloudConsentForTake(job);
        // The session can rotate while that AsyncStorage read is pending (the ownership check at
        // the head of this iteration is now stale): re-check ownership against the CURRENT session
        // before acting on the result, and park or defer exactly as that earlier check would.
        // Otherwise a job owned by A could pass this gate on A's grant and then transcribe/upload
        // under B once the await resolves.
        const ownership = guardOwnershipBeforeSubmit(job);
        if (ownership === 'deferred') break;
        if (ownership === 'parked') continue;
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
          continue;
        }
      }

      // Offline gate (§9.5): a cloud upload needs connectivity. When offline, don't
      // attempt a doomed upload — mark the card 'offline' (not failed), leave the job at
      // the head of the queue via defer(), register a one-shot reconnect re-drain, and
      // stop this pass. On-device whisper never needs the network, so it never queues.
      if (
        transcriber.id === 'cloudAssemblyAI' &&
        shouldQueueForLater({ engine: 'cloudAssemblyAI', online: await isOnlineNow() })
      ) {
        notifyOffline(job.jobId, job.uid);
        queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
        registerReconnectDrain();
        break;
      }

      // Re-resolve at the point of use, below every gate's await: see the comment on the first
      // resolution above.
      transcriber = getActiveTranscriber();

      // If a preference hydration landed during one of the gate awaits above, `transcriber` here
      // can now disagree with `gatedTranscriberId` — the engine the consent/offline checks actually
      // evaluated. Using it anyway would mean an on-device (or already-cloud-consented) gate result
      // authorizing a DIFFERENT engine's upload, which is exactly the privacy hole this guards:
      // a take could reach the cloud without the consent gate ever having evaluated the cloud
      // engine. Fix, not workaround: defer this job (it stays at the head of the runtime queue,
      // `activeId` cleared) and `continue` so the very next loop iteration re-evaluates it from the
      // top — ownership check, consent gate and offline gate all re-run against whatever engine is
      // now active. This provably cannot spin: `getActiveTranscriber()` only changes when a
      // preference hydration resolves, which happens at most once per app session, so this branch
      // can defer-and-retry the same job at most once before the two resolutions agree.
      if (transcriber.id !== gatedTranscriberId) {
        queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
        continue;
      }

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
        continue;
      }

      // A discard confirmed on this take (a Retry handed it here first) is waiting for the worker
      // to let go before it deletes anything. Let go before the upload or transcribe starts, again
      // below before any audio is sent and before the take is handed to the save callback, and
      // after every failure-path await, rather than send or save a take the user has discarded.
      // No card update: the discard settles the card. That handoff is the point of no return: the
      // save's own awaits (the store's session read, then the RPC) run after it and are not
      // recalled, so a discard confirmed after the handoff waits for the save and then removes
      // what is left.
      if (queueRuntime.discardsInFlight.has(job.jobId)) {
        queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
        continue;
      }

      try {
        if (
          shouldUseAsyncTranscription({
            engine: transcriber.id,
            durationSec: job.durationSec,
          })
        ) {
          // Long cloud take: upload the WAV to Storage and admit an audio-first
          // entry instead of transcribing locally — AssemblyAI transcribes it
          // async server-side and the transcript arrives through the entry's
          // own Realtime pipeline (status 'transcribing' -> ... -> 'enriched').
          // Any failure here (missing uid, upload, RPC) falls through to the
          // SAME catch below: WAV + persisted job retained for Retry, exactly
          // like a failed local transcribe.
          // storageObjectKey mixes createdAt into the key so a jobId that
          // recurs after an app restart (transcriptionSeq resets when the
          // queue is empty at startup) can never upsert over an unrelated
          // take's still-pending audio — see its doc in transcriptionQueue.ts.
          // createEntryAudioUploadUrl derives the `{uid}/…` prefix from the session
          // and refuses outright when that session is not the account that
          // recorded this take (job.uid) — so a job drained after an account
          // switch uploads nothing, rather than placing the previous account's
          // audio under the new account's readable prefix (GOO-557). That refusal,
          // like any other failure there, lands in the SAME catch below with the
          // WAV and job retained.
          // Mint + transfer share ONE timeout budget (not one each) so the
          // whole async-upload leg stays bounded by UPLOAD_TIMEOUT_MS, same as
          // the single-call byte-upload this replaced.
          let ownership = guardOwnershipBeforeSubmit(job);
          if (ownership === 'deferred') break;
          if (ownership === 'parked') continue;
          // The discard gate is read again inside that budget, after minting and before any audio
          // is sent (uploadWavFile checks it after its last await): a discard confirmed while the
          // target was minted sends nothing, and the leg resolves null.
          const path = await withTimeout(
            (async () => {
              const target = await createEntryAudioUploadUrl(storageObjectKey(job), uid);
              const sent = await uploadWavFile(target.signedUrl, job.wavUri, () => queueRuntime.discardsInFlight.has(job.jobId));
              return sent ? target.path : null;
            })(),
            UPLOAD_TIMEOUT_MS,
            'Upload timed out. Please try again.',
          );
          if (path === null || queueRuntime.discardsInFlight.has(job.jobId)) {
            // Let go without deleting the object, whether or not this attempt uploaded it. This
            // attempt issued no admit, but the key is the same on every attempt of this job
            // (storageObjectKey, upserted), so an earlier attempt's admit that timed out may still
            // have committed an entry that points at it. shouldDiscardUploadedAudio keeps the
            // object whenever that cannot be ruled out, and so does this: a kept object is one
            // orphan in a private bucket, a wrong delete strands a saved entry on missing audio.
            queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
            continue;
          }
          ownership = guardOwnershipBeforeSubmit(job);
          if (ownership === 'deferred') break;
          if (ownership === 'parked') continue;
          try {
            await notifyAudioUploaded(path, job.durationSec, job.promptId, job.jobId, subjectForJob(job), uid);
          } catch (e) {
            // The WAV may be in Storage with no entry claiming it (typically the
            // RPC hit the trial/quota gate). Nothing server-side will ever
            // collect an unreferenced object, so remove it here before falling
            // into the shared failure path below — but ONLY when the failure
            // proves no entry was admitted. A timeout or dropped connection
            // doesn't: the RPC can still commit after the client gives up, and
            // deleting then would strand a real entry on missing audio. See
            // shouldDiscardUploadedAudio for the full rationale. Best-effort
            // either way, and the original error is rethrown untouched so the
            // card copy + retain/retry semantics for the LOCAL WAV and the
            // persisted job are exactly as before.
            if (shouldDiscardUploadedAudio(e)) {
              await discardUploadedAudio(path);
            }
            throw e;
          }
          // Handoff complete: drop the pending card + the local WAV exactly
          // like a successful transcribe — the entry's own pipeline card takes
          // over from here.
          queueRuntime.queueState = complete(queueRuntime.queueState, job.jobId);
          await persistRemoveJob(job.jobId);
          await deleteWav(job.wavUri);
          continue;
        }

        // getActiveTranscriber().transcribe() aborts the native op
        // (handle.stop()) if the timeout fires, so a timed-out transcribe is
        // cancelled before the NEXT job re-enters whisper's single context.
        const text = await transcriber.transcribe(job.wavUri, {
          language: 'en',
          // Aborted by a discard confirmed on this take (abortWorkerJob). The cloud engine checks
          // it before the request and hands it to the request, so a take discarded before the send
          // is not sent and a request in flight is dropped rather than holding up the discard.
          signal: discardSignal,
          // The recording account, re-checked by the cloud engine immediately before the request
          // (GOO-654): the ownership gate above this block ran before the awaits inside
          // transcribe() (WAV read, session resolution), so it is stale by the time the request
          // would go out. See TranscribeOwnershipMismatchError below.
          expectedUid: uid,
        });
        if (queueRuntime.discardsInFlight.has(job.jobId)) {
          queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
          continue;
        }
        if (!isAdmissibleTranscript(text)) {
          // Empty and thin takes cannot support analysis. Purge before submission;
          // the panel offers only OK because there is no saved take to retry.
          //
          // Ownership is re-checked FIRST, for the same reason the submit path below does it:
          // the gate above this block ran before the awaits inside transcribe(), so it is
          // stale. It matters more here than there, because notifyFailed is suppressed for a
          // non-active owner while this purge is not — so an account switch mid-transcription
          // would destroy the previous owner's take silently instead of parking it for their
          // return.
          const thinOwnership = guardOwnershipBeforeSubmit(job);
          if (thinOwnership === 'deferred') break;
          if (thinOwnership === 'parked') continue;
          // WAV first, record only if the audio actually went — the order discardJobArtifacts
          // uses and tests. A record that outlives its WAV can never be retried, so the audio
          // is what has to go first.
          const wavGone = await deleteWav(job.wavUri);
          const recordGone = wavGone ? await persistRemoveJob(job.jobId) : false;
          queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
          // Both helpers report failure by returning false rather than throwing, and the
          // dismiss-only copy states "Nothing was saved". That is only true when both
          // succeeded: a surviving job is re-transcribed on the next launch. When either
          // did not, say so and keep retry/discard (peekSurfaceState keys the controls off
          // this exact message).
          // Three outcomes, not two, because what the user can DO differs in each:
          //   both gone  -> truly purged, nothing to offer but OK;
          //   audio gone -> nothing left to re-transcribe, so Retry could only fail;
          //   audio kept -> the WAV is still on disk, so Retry is genuinely possible.
          notifyFailed(
            job.jobId,
            wavGone
              ? recordGone
                ? TRANSCRIPT_TOO_SHORT_MESSAGE
                : TRANSCRIPT_TOO_SHORT_STUCK_MESSAGE
              : TRANSCRIPT_TOO_SHORT_KEPT_MESSAGE,
            job.uid,
          );
          continue;
        }
        // Save the entry. The save path (store.addEntry) bounds the irreversible
        // submit itself and treats the post-submit refresh as best-effort, so a
        // slow reload can't turn a SUCCESSFUL save into a failure->retry->
        // duplicate. A rejection here means the submit genuinely failed (or the
        // gate blocked it) -> routed to onFailed below, WAV retained for Retry.
        // storageObjectKey is reused as the submit idempotency key, not just as an
        // audio object name: it is `${jobId}-${createdAt}`, both stamped once and
        // persisted on the job, so a Retry of THIS job re-derives the identical value
        // and the server resolves it to the entry already admitted. The audio path
        // already relies on that property for its own upload key.
        const ownership = guardOwnershipBeforeSubmit(job);
        if (ownership === 'deferred') break;
        if (ownership === 'parked') continue;
        await notifyTranscribed(
          text,
          job.durationSec,
          job.promptId,
          job.jobId,
          storageObjectKey(job),
          // Not `job.subject`: jobs persisted before this field existed have no such
          // key and must submit as free takes — see subjectForJob.
          subjectForJob(job),
          // The recording account, not the live one (GOO-557).
          uid,
        );
        // Success: drop from runtime queue + durable set, then delete the WAV.
        queueRuntime.queueState = complete(queueRuntime.queueState, job.jobId);
        await persistRemoveJob(job.jobId);
        await deleteWav(job.wavUri);
      } catch (e) {
        // A discard confirmed while this attempt ran is waiting for the worker to let go, and it
        // settles the card. No failure card over it, no report, and no retry of a take being
        // deleted. An engine that stopped for the discard (its signal, above) lands here too.
        if (queueRuntime.discardsInFlight.has(job.jobId)) {
          queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
          continue;
        }
        // The cloud engine's own last-instant re-check refused to send (GOO-654): the live
        // session was no longer this take's owner by the time transcribe() reached the request.
        // Same treatment as every other ownership check in this function — parked or deferred for
        // the take's own owner, never failed, and never reported (the guard working as intended).
        if (e instanceof TranscribeOwnershipMismatchError) {
          const ownership = guardOwnershipBeforeSubmit(job);
          if (ownership === 'deferred') break;
          // 'parked' or (rarely) 'proceed' — activeUid() can already agree with job.uid again by
          // the time we re-check, even though the engine caught a live session that briefly
          // disagreed. Either way nothing was sent, so park conservatively rather than treat a
          // caught cross-account attempt as safe to retry immediately.
          queueRuntime.queueState = parkJob(queueRuntime.queueState, job.jobId);
          continue;
        }
        // A save gated by the server trial/quota is EXPECTED, not a defect: the
        // take transcribed fine but submit_entry rejected (the user hit the
        // paywall). Skip the Sentry report and show a save-specific card message
        // (Retry-after-subscribe), instead of a raw 'trial_exhausted' code under a
        // misleading "couldn't transcribe". Either way the WAV + meta are RETAINED.
        const gated = isExpectedGateRejection(e);
        if (__DEV__) {
          console.error('[goodparts] background transcription failed:', {
            jobId: job.jobId,
            message: (e as Error)?.message ?? String(e),
          });
        }

        // Not every failure is final. A request that never left the device, or a 5xx,
        // is the far end saying "not now" rather than "no" — and until this existed
        // both were treated identically to a missing file. GOODPARTS-IOS-16 is the
        // shape of it: the same edge function answered 200 twenty-two seconds after
        // the take had already been marked failed and handed to the user to deal with.
        const kind = classifyTranscriptionFailure(e, gated);
        const attempts = (job.networkAttempts ?? 0) + 1;
        if (shouldRetryTranscription(kind, attempts)) {
          // No notify: the card stays "Transcribing your entry…", which is the truth —
          // the take is still being worked on. Announcing a blip that clears in five
          // seconds is precisely the noise this exists to remove.
          Sentry.addBreadcrumb({
            category: 'transcription',
            level: 'info',
            message: 'retrying a network-shaped transcription failure',
            data: { jobId: job.jobId, attempts },
          });
          await persistNetworkAttempt(job.jobId, attempts);
          // Read again after the write: a discard confirmed during it holds the take now. Let go
          // of the job instead of deferring it, which would keep it queued and schedule a retry
          // that drains a take whose WAV and record the discard is about to delete.
          if (queueRuntime.discardsInFlight.has(job.jobId)) {
            queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
            continue;
          }
          queueRuntime.queueState = deferJob(queueRuntime.queueState, job.jobId);
          // Both recoveries, because they cover different failures: the reconnect hook
          // catches a real offline→online transition, the timer catches a blip that
          // never moved the connectivity state. Whichever fires first re-drains; the
          // other then finds the work already done and no-ops.
          registerReconnectDrain();
          scheduleTranscriptionRetry(retryDelayMs(attempts));
          // Break rather than continue: defer leaves the job at the head of the queue,
          // so looping would re-pick it immediately and spend the whole budget in one
          // tight loop with none of the waiting that makes a retry worth doing.
          break;
        }

        // session_mismatch is not reported either: the server refused this take because the
        // session is no longer the account that recorded it, which is the guard working. The
        // WAV and job are retained like any other failure, so the take is still retryable once
        // its own account is signed in again (GOO-557).
        if (!gated && !isSessionMismatch(e)) {
          // A cloud non-2xx carries its status / proxy headers / body snippet on the
          // error (transcribeDiagnostics); empty for every other failure (GOO-480).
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
        // Failure: drop from the runtime queue but RETAIN the WAV + persisted
        // meta so Retry re-transcribes the same file and relaunch auto-retries.
        queueRuntime.queueState = failJob(queueRuntime.queueState, job.jobId);
      }
    }
  } finally {
    releaseWorkerJob();
    queueRuntime.transcribeInFlight = false;
  }
}
