import { pcm16Level, type RecordingLevel } from './recordingLevel';
import { onTranscriptionPreferenceLanded } from './transcriptionPreference';
import { setAudioModeAsync } from 'expo-audio';
import type { ReflectSubjectRef } from '../data/reflectSubject';
import { AppState, type AppStateStatus } from 'react-native';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from './sentry';
import { abandonRecordingFocus } from './audioFocus';
import { MIC_DENIED_ERROR, SAVE_FAILED_MESSAGE, type AutoStopReason } from './recordingFlowMessages';
import * as FileSystem from 'expo-file-system/legacy';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { wavFileChunks } from './wav';
import { File, FileMode } from 'expo-file-system';
import {
  enqueue,
  fail as failJob,
  queueAfterPersistAdd,
  pendingTakeCountForOwner,
  hasTakeOwner,
  adoptOwnerlessJobs,
  restampMergedJobs,
  restampMergedSnapshots,
  liveConsentWaitingIds,
  resumeCandidates,
  resumeCardCandidates,
  strandedCardCandidates,
} from './transcriptionQueue';
import {
  hydrate,
  planOrphanWavDeletions,
  planStartupPersistedRewrite,
  resolvedPendingTakeCount,
} from './transcriptionQueueStartup';
import {
  discardJobArtifacts,
  discardRestoredCardMessage,
  isQueued,
  planRetry,
  type DiscardOutcome,
  type RetryOutcome,
} from './transcriptionDiscard';
import {
  MERGED_TAKE_OWNERS_KEY,
  parseMergedTakeOwners,
  serializeMergedTakeOwners,
  unionMergedTakeOwners,
  withMergedTakeOwner,
  type MergedTakeOwner,
} from './mergedTakeOwners';
import {
  PCM_SAMPLE_RATE,
  elapsedSeconds,
  focusStopReason,
  startAppStateBaseline,
  normalizeRecordingError,
} from './recordingUtils';
import type { Transcriber } from './transcription/types';
import { activeTranscriberId } from './transcription/registry';
import { cloudAssemblyAITranscriber } from './transcription/cloudAssemblyAI';
import { withTimeout } from './recordingAsync';
import { createWhisperTranscriber, isWhisperModelDownloaded, isContextInitializing } from './whisperModel';
import { isEyesClosedRecordingEnabled } from './eyesClosedMode';
import type { TakeMode } from './recordingLiveHooks';
export { isWhisperModelDownloaded, isContextInitializing };
import { whisperCacheDir, wavPathForJob } from './recordingPaths';
import {
  CONTEXT_READY_TIMEOUT_MS,
  queueRuntime,
  nextJobId,
} from './transcriptionQueueRuntime';
import {
  readPersistedJobs,
  persistAddJob,
  persistMarkSubmitted,
  persistNetworkAttempt,
  persistRemoveJob,
  deleteWav,
  listRecordingWavJobIds,
  serializePersist,
  writePersistedJobs,
} from './transcriptionPersistence';
import {
  drainTranscriptions,
  activeUid,
  notifyPending,
  notifyStranded,
  abortWorkerJob,
  workerReleased,
  resumeConsentWaitingTakes,
  notifyFailed,
  setActiveTranscriberResolver,
} from './transcriptionDrain';
// For the provider's saves, which run inside the worker's hold and end a wait on a discard.
export { workerJobSignal } from './transcriptionDrain';
import { chunksUpTo, createPcmCapture, type ActiveCapture, type CaptureMark } from './pcmCapture';
import {
  enforceLiveDeadlines,
  wireAudioFocus,
  startDurationTimer,
  subscribeAppStateAutoStop,
  syncAppStateAtCommit,
} from './recordingLiveHooks';
import {
  prepareRecordingStart,
  drainPendingAutoStop as drainAutoStopPromise,
} from './recordingStartPrepare';

// Transcription model: stream raw PCM from the mic into an in-memory buffer while
// recording, then on stop write a single 16 kHz mono WAV and transcribe the WHOLE
// file once. This is whisper.rn's file `transcribe()` path — accurate over the
// full take (no slice-boundary drops, no VAD early-cutoff) and no live preview.
// (Realtime streaming cut recordings short + missed audio; see the design doc.)
// PCM_SAMPLE_RATE lives in recordingUtils so the per-OS buffer tuning can be
// derived from it under test.
// ---------------------------------------------------------------------------
// Background transcription queue
//
// Transcription is decoupled from the live recording session. On stop the WAV is
// written to a jobId-scoped file and a TranscriptionJob is enqueued; a
// single-flight worker (`drainTranscriptions`) transcribes each job serially on
// whisper's one context. recording.ts stays store-free — the store learns about
// pending/transcribed/failed jobs ONLY through the module-level callbacks below,
// registered once via `configureTranscription`.
// ---------------------------------------------------------------------------

/**
 * Register the store-facing transcription callbacks (once, on app mount). Also
 * kicks the one-time startup sweep now that a callback exists to replay pending
 * cards onto — see {@link ensureTranscriptionStartup}.
 */
export function configureTranscription(cb: TranscriptionCallbacks): void {
  queueRuntime.transcriptionCallbacks = cb;
  queueRuntime.stopConsentListener ??= onTranscriptionPreferenceLanded(() => void resumeConsentWaitingTakes());
  void ensureTranscriptionStartup();
}

export interface RecordingState {
  /** Transient mic feedback; never persisted with the take. */
  audioLevel: RecordingLevel;
  isRecording: boolean;
  isTranscribing: boolean;
  duration: number;
  transcription: string;
  /** Retained for the state shape; always '' — transcription happens on stop, not live. */
  partialTranscript: string;
  error: string | null;
}

export interface RecordingResult {
  transcription: string;
  duration: number;
}


/**
 * Module-level callbacks the transcription worker uses to talk to the store,
 * keeping recording.ts free of store imports. Registered ONCE via
 * {@link configureTranscription} (not per-recording): a job can finish after a
 * newer recording has started, so these OUTLIVE any single live session —
 * unlike `onStateChange`, which stays per-call.
 */
export interface TranscriptionCallbacks {
  /**
   * Fired synchronously in the stop path right after the WAV is written +
   * enqueued (and again on Retry / startup rehydrate). `createdAt` is passed so
   * the pending card shares the job's wall-clock stamp — required for stable
   * feed ordering and kill-safe rehydrate.
   */
  onPending: (
    jobId: string,
    durationSec: number,
    promptId: string | null,
    createdAt: number,
    status?: 'transcribing' | 'consent' | 'stranded',
  ) => void;
  /**
   * Fired when a job transcribes to non-empty text. RETURNS A PROMISE: the
   * wiring awaits `saveEntry(...)` then resolves the pending card. It RESOLVES on
   * a successful save and REJECTS if the save throws — the worker routes the
   * rejection to {@link onFailed}.
   */
  onTranscribed: (
    text: string,
    durationSec: number,
    promptId: string | null,
    jobId: string,
    /**
     * Idempotency key for submit_entry, derived from the persisted job so it is
     * IDENTICAL across a retry of the same take. Supplied here rather than rebuilt
     * downstream because only this module holds the job; `jobId` alone is not enough
     * (it is a per-session counter that resets on relaunch — see storageObjectKey).
     */
    clientKey: string,
    /** What the take was a reflection on, or null for a free take / prompt answer.
     *  Carried on the job, so a reflection still attributes correctly when the drain
     *  runs after the modal closed or in a later session (GOO-375). */
    subject: ReflectSubjectRef | null,
    /**
     * The account that RECORDED this take — the uid stamped on the job at creation. The save
     * must name this account to the server, not whichever session is live when the drain gets
     * here: a take can finish transcribing after a switch, and naming the live account would
     * make the server accept the previous account's transcript into the new one (GOO-557).
     */
    ownerUid: string | null,
  ) => Promise<void>;
  /** Fired on transcribe error, timeout, empty/no-speech, OR save failure. */
  onFailed: (jobId: string, error: string) => void;
  /** Fired when a cloud upload can't proceed because the device is offline — the
   *  take is queued (not failed) and auto-retries on reconnect. */
  onOffline: (jobId: string) => void;
  /**
   * Fired for a long cloud take INSTEAD OF {@link onTranscribed}: there is no
   * local transcript to hand over. `storagePath` is the just-uploaded WAV's
   * object path in the `entry-audio` bucket (from `createEntryAudioUploadUrl`
   * + the direct-to-Storage upload below). RETURNS A PROMISE: the wiring
   * admits an audio-first entry via `submit_audio_entry`,
   * then resolves the pending card — the entry's pipeline card takes over from
   * here. The store action deliberately does NOT open a Realtime subscription
   * of its own (it has no lifecycle to unsubscribe on, so the channel would
   * leak); live tracking is owned by `usePipelineJobs`'s ref-counted
   * acquire/release, which picks the row up from its 'transcribing' status like
   * any other running entry. Mirrors onTranscribed's save-then-resolve shape.
   * REJECTS on an RPC failure, routed to {@link onFailed} by the worker (WAV +
   * persisted job retained for Retry; the uploaded Storage object is cleaned up
   * — see discardUploadedAudio).
   */
  onAudioUploaded: (
    storagePath: string,
    durationSec: number,
    promptId: string | null,
    jobId: string,
    /** See onTranscribed's `subject` — a long reflection goes up as audio, so the
     *  attribution must not depend on how long the user spoke (GOO-375). */
    subject: ReflectSubjectRef | null,
    /** See onTranscribed's `ownerUid`. */
    ownerUid: string | null,
  ) => Promise<void>;
  /** Fired when a persisted job already has `submittedEntryId` — finish handoff
   *  without re-transcribing or re-submitting. Must load the entry before it
   *  resolves the pending card; see completeSubmittedJob. */
  onAlreadySubmitted: (jobId: string) => Promise<void>;
  /**
   * The uid of the CURRENT session, read at call time rather than captured, because the
   * worker outlives any single session — a take can finish draining after a sign-out.
   * Jobs are stamped with their recording session's uid and only drained for a matching
   * one, so a prior user's audio can never be admitted into a later account.
   */
  currentUid: () => string | null;
}

export async function markJobSubmitted(jobId: string, entryId: string): Promise<void> {
  await persistMarkSubmitted(jobId, entryId);
}
async function enqueueTranscription(
  chunks: Uint8Array[],
  durationSec: number,
  promptId: string | null,
  subject: ReflectSubjectRef | null,
  onStateChange: (state: Partial<RecordingState>) => void,
  owns: () => boolean,
  /** The account captured when this take STARTED; see activeOwnerUid. */
  ownerUid: string | null,
): Promise<boolean> {
  // Only a capture that retained its first non-empty PCM buffer can be finalized.
  const wavChunks = wavFileChunks(chunks, PCM_SAMPLE_RATE)!;

  // Ensure the startup sweep has seeded queueRuntime.transcriptionSeq past any persisted
  // survivor BEFORE minting a jobId — otherwise a recording stopped before
  // startup finishes could mint an id that collides with a rehydrated job, and
  // enqueue's jobId-idempotency would silently drop this recording. Normally
  // already resolved (startup runs on mount), so this awaits an instant promise.
  await ensureTranscriptionStartup();
  const jobId = nextJobId();
  const wavUri = wavPathForJob(jobId);
  // The ONLY wall-clock read on the stop path — stamped once and carried onto the
  // job + pending card so persisted job, card, and feed order share one value.
  const createdAt = Date.now();

  await FileSystem.makeDirectoryAsync(whisperCacheDir(), { intermediates: true });
  // Stream header + PCM chunks through a FileHandle instead of one base64 string
  // (GOO-492): the old writeAsStringAsync path shipped ~2.67 base64 chars per PCM
  // byte across the bridge — ~77 M chars for a 30-minute take — with a full-WAV
  // Uint8Array behind it. writeBytes is synchronous JSI; each chunk crosses by
  // reference and the peak transient on this path is one mic chunk.
  const wavFile = new File(wavUri);
  wavFile.create({ overwrite: true, intermediates: true });
  const handle = wavFile.open(FileMode.Truncate);
  try {
    for (const part of wavChunks) handle.writeBytes(part);
  } finally {
    handle.close();
  }

  // Stamped at creation, from the session that actually recorded it. Never re-derived
  // later: by the time the worker drains this job the current uid may have rotated, and
  // reading it then is exactly the leak this field exists to prevent.
  // The account the take started under, not whichever is live after the stop path's awaits.
  // Falls back to the live uid only when there was no session at all when recording began, the
  // same stamp this line always used.
  // The one exception to "never re-derived" is a proven merge (GOO-526): a take started under an
  // anonymous account whose journal has since moved into a permanent account is that account's,
  // so the start-time owner is stamped through the merged-owner list.
  // Stamped through restampMergedJobs rather than ownerAfterMerge alone, so a re-owned take also
  // records the account it was recorded under, whose consent covers it (GOO-654).
  const [job] = restampMergedJobs(
    [{ jobId, wavUri, durationSec, promptId, subject, createdAt, uid: ownerUid ?? activeUid() }],
    queueRuntime.mergedOwners,
  );
  const persisted = await persistAddJob(job);
  // A merge proven while the add waited on the persist chain re-stamped the durable copy there;
  // the runtime copy gets the same stamp here.
  const queued = restampMergedJobs([job], queueRuntime.mergedOwners)[0];
  queueRuntime.queueState = queueAfterPersistAdd(queueRuntime.queueState, queued, persisted);
  if (!persisted) {
    await deleteWav(wavUri);
    if (owns()) {
      safeNotify(onStateChange, {
        error: SAVE_FAILED_MESSAGE,
        isRecording: false,
        isTranscribing: false,
      });
    }
    return false;
  }
  notifyPending(jobId, durationSec, promptId, createdAt, queued.uid);
  void drainTranscriptions();
  return true;
}

/**
 * Re-enqueue a previously failed job (same jobId + on-disk WAV), re-emit its
 * pending card (upserts it back to 'transcribing'), and kick the worker. The WAV
 * + persisted meta were retained on failure.
 *
 * Resolves 'missing' when there is no durable record left to retry — the caller must
 * handle that rather than assume the retry took. A pending card only ever exists
 * because a job record existed when it was replayed, so a miss here means the
 * record was removed since (a discard race, or a corrupt queue): the audio is
 * gone and no amount of retrying brings it back. Silently returning stranded the
 * user, and now that the failed take owns a panel in the app-wide top bar rather
 * than a card they can scroll past, it stranded them on every tab.
 */
/**
 * How many takes are still on this device without an entry row of their own —
 * queued, mid-transcription, or failed and awaiting Retry.
 *
 * Exposed for the sign-in guard (GOO-354). A queued take is invisible to any
 * server-side count because no `entries` row exists yet, and it is more fragile
 * than one that does: the WAV is on disk and the job carries the uid that recorded
 * it, so a session switch leaves `isDrainableBy` rejecting it forever.
 *
 * Only counts takes owned by this session (including proven merged owners). Other
 * accounts' parked takes remain on disk and get a discard-only card, but must not
 * force an unrelated sign-in to merge or refuse.
 */
export async function pendingTakeCount(): Promise<number | null> {
  // Await the startup sweep first. `queueRuntime.persistedJobs` is empty until it hydrates from
  // AsyncStorage, so reading it early reports zero takes on a device that has
  // several — and zero is exactly the answer that lets the sign-in proceed. The
  // sweep is memoized, so this is a no-op once it has run.
  await ensureTranscriptionStartup();
  // null, not 0, when the durable set could not be read. A storage or parse failure
  // leaves `queueRuntime.persistedJobs` empty, which is indistinguishable from a device with no
  // takes — and answering 0 there waves through the exact session switch this count
  // exists to stop.
  const uid = activeUid();
  return resolvedPendingTakeCount(
    pendingTakeCountForOwner(queueRuntime.persistedJobs, uid, queueRuntime.mergedOwners),
    queueRuntime.persistedJobsUnreadable,
    queueRuntime.wavListingUnreadable,
    // The owner filter above resolves through the merged-owner list, so an unreadable list is a
    // hole in this count exactly like an unreadable queue: it hides a take a proven merge already
    // made this account's, and the 0 that leaves is the answer that lets the switch through.
    queueRuntime.mergedOwnersUnreadable,
  );
}

/** Count durable consent-waiting takes owned by the active account. */
export async function consentWaitingTakeCount(): Promise<number> {
  await ensureTranscriptionStartup();
  return liveConsentWaitingIds(queueRuntime.consentWaiting, queueRuntime.persistedJobs, activeUid()).length;
}

export async function retryTranscription(jobId: string): Promise<RetryOutcome> {
  const before = planRetry(jobId, queueRuntime.persistedJobs, queueRuntime.discardsInFlight);
  if (before.outcome !== 'retrying') return reportUnretried(jobId, before.outcome);
  // A manual Retry is the user deciding to try again, so it gets a fresh network
  // budget. Without the reset, a take whose automatic retries were already spent
  // would fail terminally on the very next blip, every time it was retried.
  await persistNetworkAttempt(jobId, 0);
  // Decided again after the await. A discard confirmed on this card while the reset was being
  // written holds the take now, and re-enqueueing it would hand the worker a take being deleted.
  const plan = planRetry(jobId, queueRuntime.persistedJobs, queueRuntime.discardsInFlight);
  if (plan.outcome !== 'retrying') return reportUnretried(jobId, plan.outcome);
  const { job } = plan;
  queueRuntime.queueState = enqueue(queueRuntime.queueState, { ...job, networkAttempts: 0 });
  notifyPending(job.jobId, job.durationSec, job.promptId, job.createdAt, job.uid);
  void drainTranscriptions();
  return 'retrying';
}

/** A retry that found no record is reported: a card should not outlive its record. */
function reportUnretried<T extends Exclude<RetryOutcome, 'retrying'>>(jobId: string, outcome: T): T {
  if (outcome === 'missing') {
    Sentry.captureException(new Error(`retryTranscription: no persisted job for ${jobId}`), {
      tags: { flow: 'retryTranscription' },
    });
  }
  return outcome;
}

/**
 * Discard a failed job: drop it from the runtime queue + durable set and delete
 * its WAV. (The store drops the pending card via resolvePendingTranscription.)
 *
 * Resolves 'discarded' only when BOTH the WAV and the durable record are gone. The pending card
 * is the take's only Retry/Discard surface, so the caller keeps it otherwise. The WAV goes first
 * and the order lives in discardJobArtifacts, where it is tested: a failed delete leaves the take
 * whole and Retry still finds its record, and a record write that fails after the WAV is gone
 * is reported as 'record-kept'. A second Discard finishes that, and the next launch purges it.
 *
 * The take is gated from the first synchronous line until the discard settles: Retry and the
 * session resume leave it alone, and a worker already holding it (because a Retry got there first)
 * lets go before its next irreversible step, which the discard waits for before deleting. A
 * second call for the same take joins the first, so the gate cannot end while one still runs.
 */
export function discardTranscription(jobId: string): Promise<DiscardOutcome> {
  const running = queueRuntime.discardsInFlight.get(jobId);
  if (running) return running;
  // Both read before failJob takes the job out of the queue; see discardRestoredCardMessage.
  const wasQueued = isQueued(queueRuntime.queueState, jobId);
  const ownerUid = queueRuntime.persistedJobs.find((j) => j.jobId === jobId)?.uid;
  queueRuntime.queueState = failJob(queueRuntime.queueState, jobId);
  const run = discardJobArtifacts(jobId, queueRuntime.persistedJobs, {
    workerReleased,
    deleteWav,
    removeRecord: persistRemoveJob,
    wavPathForJob,
  })
    .then((outcome) => {
      const restored = discardRestoredCardMessage(outcome, wasQueued);
      if (restored) notifyFailed(jobId, restored, ownerUid);
      return outcome;
    })
    .finally(() => {
      const next = new Map(queueRuntime.discardsInFlight);
      next.delete(jobId);
      queueRuntime.discardsInFlight = next;
    });
  queueRuntime.discardsInFlight = new Map(queueRuntime.discardsInFlight).set(jobId, run);
  // After the gate is set, so a worker whose request this drops finds the discard when it lands.
  abortWorkerJob(jobId);
  return run;
}

/**
 * The owners the queue references, for evicting merged-owner pairs no take needs any more. Null
 * until the startup sweep has read the durable set, and while it is unreadable: nothing is then known
 * to be unreferenced, and a pair evicted on that guess would strand the takes it re-owns.
 */
function referencedTakeUids(): ReadonlySet<string> | null {
  if (!queueRuntime.persistedJobsLoaded || queueRuntime.persistedJobsUnreadable) return null;
  const uids = [...queueRuntime.persistedJobs, ...queueRuntime.queueState.queue].map((job) => job.uid);
  return new Set(uids.filter(hasTakeOwner));
}

function reportUnreadableMergedOwners(): void {
  Sentry.captureMessage('merged take owners unreadable', {
    level: 'warning',
    tags: { flow: 'readMergedOwners' },
  });
}

/**
 * Reads the stored merged-owner list into memory, keeping every pair memory already has. Run by the
 * startup sweep before its resume, so a take whose re-stamp never reached the durable set before a
 * kill is re-owned on this launch. A failed read leaves memory as it is.
 */
async function loadMergedOwners(): Promise<void> {
  try {
    const { owners, corrupt } = parseMergedTakeOwners(
      await AsyncStorage.getItem(MERGED_TAKE_OWNERS_KEY),
    );
    // `corrupt` covers a value that would not parse AND one that parsed but lost an entry; either
    // way the list in memory is missing pairs it cannot recover, and the pending-take count reads
    // that list to decide which takes are this account's. Recorded so the count can answer
    // "unknown" instead of quietly treating the gap as "no merges happened" (GOO-591).
    queueRuntime.mergedOwnersUnreadable = corrupt;
    if (corrupt) reportUnreadableMergedOwners();
    queueRuntime.mergedOwners = unionMergedTakeOwners(queueRuntime.mergedOwners, owners, null);
  } catch (e) {
    queueRuntime.mergedOwnersUnreadable = true;
    Sentry.captureException(e, { tags: { flow: 'readMergedOwners' } });
  }
}

/**
 * Makes the merged-owner list in memory durable: reads what is stored, merges memory over it, and
 * writes the union. Serialized on its own chain rather than the queue's, so a sign-in waiting on it
 * never waits behind the drain's queue writes. Resolves true once memory's list is on disk, false
 * when it is not; never rejects.
 *
 * A failed read writes nothing: the stored list may hold pairs this process never loaded, and a write
 * from memory alone would drop them. A stored value the parser could not take back whole — not a
 * list at all, or a list an entry fell out of — is reported and replaced by what it did yield,
 * since what fell out cannot be recovered and keeping it would block every later merge.
 */
function persistMergedOwners(): Promise<boolean> {
  const run = queueRuntime.mergedOwnersChain.then(writeMergedOwners, writeMergedOwners);
  queueRuntime.mergedOwnersChain = run.catch(() => false);
  return run;
}

async function writeMergedOwners(): Promise<boolean> {
  let raw: string | null;
  try {
    raw = await AsyncStorage.getItem(MERGED_TAKE_OWNERS_KEY);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'readMergedOwners' } });
    return false;
  }
  const { owners, corrupt } = parseMergedTakeOwners(raw);
  if (corrupt) reportUnreadableMergedOwners();
  queueRuntime.mergedOwners = unionMergedTakeOwners(queueRuntime.mergedOwners, owners, referencedTakeUids());
  const serialized = serializeMergedTakeOwners(queueRuntime.mergedOwners);
  if (serialized === raw) return true;
  try {
    await AsyncStorage.setItem(MERGED_TAKE_OWNERS_KEY, serialized);
    return true;
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'writeMergedOwners' } });
    return false;
  }
}

/**
 * Re-owns the takes still queued under a merged anonymous account to the account its journal moved
 * into (GOO-526). Called by auth.ts, only with a pair `mergedTakeOwnerFor` proved.
 *
 * The pair goes into memory at once, so a take stopped from here on is stamped with the new owner,
 * and a card the drain reports for a stale copy still reaches the user. The queue's re-stamp and the
 * resumes that give the takes their cards run in the background. The promise is the durable write of
 * the pair: false when it did not land, or when the pair conflicts with a recorded merge (one
 * destination per source, one hop), which leaves the takes as they are. Never rejects.
 */
export function adoptMergedTakes(owner: MergedTakeOwner): Promise<boolean> {
  const next = withMergedTakeOwner(queueRuntime.mergedOwners, owner, referencedTakeUids());
  if (!next.some((listed) => listed.from === owner.from && listed.to === owner.to)) {
    Sentry.captureMessage('merged take owner conflicts with a recorded merge', {
      level: 'warning',
      tags: { flow: 'mergedTakeOwner' },
    });
    return Promise.resolve(false);
  }
  queueRuntime.mergedOwners = next;
  void restampAndResume();
  return persistMergedOwners();
}

/**
 * The background half of adoptMergedTakes: re-stamp both queue snapshots, then resume, a second time
 * when the worker held a take. The first resume gives every re-owned take its card and leaves the
 * held one alone. The worker's copy of that one still names the old owner, so it parks at its next
 * ownership check (or reports through a card that resolves through the list), and the resume after
 * the worker lets go queues the re-stamped copy. Reports and never throws.
 */
async function restampAndResume(): Promise<void> {
  try {
    await ensureTranscriptionStartup();
    await serializePersist(() => restampAndAdopt(null));
    const held = queueRuntime.workerJob?.jobId ?? null;
    await resumeTranscriptionForSession();
    if (held === null) return;
    await workerReleased(held);
    await resumeTranscriptionForSession();
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'adoptMergedTakes' } });
  }
}

/**
 * One persist-chain op: re-stamp both queue snapshots through the merged-owner list, then, for a
 * resume, adopt ownerless jobs for `uid` while it is still the live account. Run on the chain so a
 * write that lands meanwhile (a stop's add, a submitted mark) is not overwritten by an older
 * snapshot. Writes nothing when nothing changed.
 *
 * A failed write keeps the re-stamp in memory, where the drain needs it and every later write carries
 * it to disk, and undoes only the adoption, as before. A relaunch re-stamps again from the stored list.
 */
async function restampAndAdopt(uid: string | null): Promise<void> {
  const restamped = restampMergedSnapshots(queueRuntime.queueState, queueRuntime.persistedJobs, queueRuntime.mergedOwners);
  queueRuntime.queueState = restamped.queue;
  const next =
    uid !== null && activeUid() === uid
      ? adoptOwnerlessJobs(restamped.persisted, uid)
      : restamped.persisted;
  if (next === queueRuntime.persistedJobs) return;
  queueRuntime.persistedJobs = next;
  if (!(await writePersistedJobs(next))) queueRuntime.persistedJobs = restamped.persisted;
}

/**
 * Stamps every ownerless take with `uid`, the anonymous account a merge claim is being minted from,
 * before the sign-in switches away from it (GOO-526). A take recorded with no session at all would
 * otherwise be adopted by whichever account resumes next, even when the merge is never proven;
 * stamped, it moves only with that account's other takes. A failed write keeps the stamp in memory,
 * where the sign-in that follows needs it, and later writes carry it to disk.
 */
export async function adoptOwnerlessTakesFor(uid: string): Promise<void> {
  await ensureTranscriptionStartup();
  await serializePersist(async () => {
    const queued = adoptOwnerlessJobs(queueRuntime.queueState.queue, uid);
    if (queued !== queueRuntime.queueState.queue) queueRuntime.queueState = { ...queueRuntime.queueState, queue: queued };
    const next = adoptOwnerlessJobs(queueRuntime.persistedJobs, uid);
    if (next === queueRuntime.persistedJobs) return;
    queueRuntime.persistedJobs = next;
    await writePersistedJobs(next);
  });
}

/**
 * Do the session-dependent half of startup, and re-do it whenever the session changes.
 *
 * Split out of {@link runStartupSweep} because that runs on app mount, before auth has
 * resolved a uid, and three of its steps only make sense once one exists:
 *
 *  - **Ownership adoption** for jobs persisted before the `uid` field. With no uid there
 *    is nobody to adopt them to, and the sweep is memoized, so doing it there would
 *    strand every legacy take permanently.
 *  - **Pending cards.** A card replayed before attribution could show the next user a
 *    previous user's take, on a card the drain then never resolves.
 *  - **The drain**, which declines everything while the uid is unknown.
 *
 * Idempotent and safe to call repeatedly: `enqueue` is keyed by jobId, `notifyPending`
 * upserts its card, and the drain is single-flight. Called after the sweep and again on
 * every uid change (see RecordingProvider), which is what lets a parked take resume when
 * its account signs back in.
 */
export async function resumeTranscriptionForSession(): Promise<void> {
  const uid = activeUid();
  if (!uid) return;

  try {
    await ensureTranscriptionStartup();
    // Re-checked after every await below, not just once at the top. Startup and the adoption
    // write can both outlast an account switch, and `notifyPending` puts a card straight into
    // the journal store — so a replay that resumed for the previous account would repopulate
    // the list the store's auth subscription has just cleared, visible under the new account
    // (GOO-556). The resume RecordingProvider starts for the account now active replays that
    // account's jobs instead.
    if (activeUid() !== uid) return;

    // Re-stamp the takes of merged accounts (GOO-526) and adopt jobs written before `uid`
    // existed. On the persist chain, so a write landing meanwhile is not overwritten by this
    // snapshot; it writes nothing when nothing changed, so a normal launch performs no write.
    await serializePersist(() => restampAndAdopt(uid));
    if (activeUid() !== uid) return;

    // Only this session's takes re-enter the runtime queue and get a card. A foreign job
    // stays in `queueRuntime.persistedJobs` — recoverable if that account returns, or once a proven merge
    // re-owns it — but is invisible and inert here. A take being discarded stays out of both.
    //
    // The take the worker holds is the one difference between the two: it keeps its card, because
    // the user is watching it transcribe and the provider clears every card on the uid change a
    // merge causes, but it is not queued a second time behind the worker. See resumeCandidates.
    const heldJobId = queueRuntime.workerJob?.jobId ?? null;
    for (const job of resumeCandidates(queueRuntime.persistedJobs, uid, queueRuntime.discardsInFlight, heldJobId)) {
      queueRuntime.queueState = enqueue(queueRuntime.queueState, job);
    }
    for (const job of resumeCardCandidates(queueRuntime.persistedJobs, uid, queueRuntime.discardsInFlight)) {
      notifyPending(job.jobId, job.durationSec, job.promptId, job.createdAt, job.uid);
    }
    for (const job of strandedCardCandidates(queueRuntime.persistedJobs, uid, queueRuntime.discardsInFlight)) {
      notifyStranded(job.jobId, job.createdAt);
    }

    void drainTranscriptions();
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'resumeTranscriptionForSession' } });
  }
}

/** Runs the startup sweep at most once (memoized). */
function ensureTranscriptionStartup(): Promise<void> {
  if (!queueRuntime.startupPromise) queueRuntime.startupPromise = runStartupSweep();
  return queueRuntime.startupPromise;
}

/**
 * Startup rebuild + self-clean (runs once, after a callback is registered):
 *  1. read the persisted durable set,
 *  2. seed the jobId counter past every surviving id (collision-safety),
 *  3. hydrate the queue from persisted jobs whose WAV still exists; purge the
 *     rest from persistence,
 *  4. replay a pending card for each survivor so the feed repopulates,
 *  5. sweep orphaned `recording-*.wav` (on disk but not persisted) to stop
 *     killed/failed jobs leaking WAV files,
 *  6. kick the worker to auto-retry survivors.
 */
async function runStartupSweep(): Promise<void> {
  try {
    queueRuntime.persistedJobs = await readPersistedJobs();
    queueRuntime.persistedJobsLoaded = true;
    // Before the resume below, so a take whose re-stamp never reached the durable set is re-owned
    // from the stored list on this launch (GOO-526).
    await loadMergedOwners();
    queueRuntime.transcriptionSeq = queueRuntime.persistedJobs.reduce(
      (max, j) => Math.max(max, Number(j.jobId) || 0),
      0,
    );

    const existingWavJobIds = await listRecordingWavJobIds();
    const { state } = hydrate(queueRuntime.persistedJobs, existingWavJobIds);
    // Deliberately does NOT populate `queueRuntime.queueState`. resumeTranscriptionForSession() does
    // that, from the ADOPTED queueRuntime.persistedJobs, and it must be the only writer here: `enqueue`
    // is idempotent by jobId, so a pre-adoption copy placed in the queue now would WIN
    // over the adopted one later. The stale copy still carries no uid, isDrainableBy
    // rejects it, and the drain parks it — defeating adoption entirely and stranding the
    // legacy take this migration exists to rescue.
    //
    // `state.queue` is still used below, for the persistence purge and the orphan-WAV
    // survivor set. Both are uid-independent and neither needs the runtime queue.
    // Purge persisted jobs whose WAV is gone (dropped survivors).
    if (planStartupPersistedRewrite(queueRuntime.wavListingUnreadable, queueRuntime.persistedJobs.length, state.queue.length) === 'rewrite') {
      const before = queueRuntime.persistedJobs;
      queueRuntime.persistedJobs = state.queue;
      if (!(await writePersistedJobs(queueRuntime.persistedJobs))) queueRuntime.persistedJobs = before;
    }

    // Pending cards and the drain are BOTH session-dependent, so neither happens here:
    // this runs on mount, before auth has resolved a uid. Replaying a card for a job we
    // cannot yet attribute would show the next user a previous user's take (its duration,
    // prompt and timestamp) on a card that then never resolves, because the drain would
    // decline the job. resumeTranscriptionForSession() does both once a uid exists.

    for (const orphanId of planOrphanWavDeletions(
      existingWavJobIds,
      state.queue.map((j) => j.jobId),
      queueRuntime.persistedJobs.map((j) => j.jobId),
      queueRuntime.persistedJobsUnreadable,
      queueRuntime.wavListingUnreadable,
    )) {
      await deleteWav(wavPathForJob(orphanId));
    }

    // Orphan cleanup above is uid-independent (a WAV with no persisted job belongs to
    // nobody), so it stays here. Everything session-dependent is deferred.
    void resumeTranscriptionForSession();
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'transcriptionStartup' } });
  }
}
export interface StartRecordingCallbacks {
  /** Fired once when the recording crosses the soft-warn threshold so the UI can hint the user. */
  onApproachingLimit?: (secondsRemaining: number) => void;
  /**
   * Fired when the recording stops without an explicit `stopRecording()` call
   * (max-duration cap, app backgrounding). The caller is responsible for
   * persisting the result via this callback — there is no return-value path
   * for non-user-initiated stops.
   */
  onAutoStop?: (result: RecordingResult | null, reason: AutoStopReason, saved: boolean) => void;
  /**
   * Fired once per stopped take, after its WAV write and queue persist settle: `saved` is true
   * only when the take was queued. Carries the `takeKey` passed at start. Reported whether or not
   * the take still owns the live session — unlike the app-wide error, which a newer take's start
   * clears and a superseded stop never emits — so a UI can tell THIS take's outcome (GOO-731).
   */
  onSaveSettled?: (takeKey: string | null, saved: boolean) => void;
}

/** The callbacks a live take's timer, auto-stop and focus hooks call; always present. */
export type LiveTakeCallbacks = Required<Pick<StartRecordingCallbacks, 'onApproachingLimit' | 'onAutoStop'>>;

let capture: ActiveCapture | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
// Elapsed seconds as last shown; read from the wall clock since `takeStartedAt`, not counted
// in ticks, because Android pauses JS timers while the app is away (GOO-742).
let trackedDuration = 0;
let takeStartedAt = 0;
let warnFired = false;
let isProcessingStop = false;
let appStateSubscription: { remove: () => void } | null = null;
// GOO-500 (Android): transient audio focus held for the take + the focus-change
// subscription that ends it honestly when another app takes the microphone.
let audioFocusUnsub: (() => void) | null = null;
// A stop-worthy focus event that landed BEFORE `capture` was committed (the
// native 'silenced' event is edge-triggered and never re-fires) — applied the
// moment the take goes live, cleared on every teardown.
let pendingFocusInterrupt: string | null = null;
let appStateLast: AppStateStatus = 'active';
// Armed on Android when 'background' arrives: a runtime-permission dialog, the Google
// account picker or the Play Billing sheet pause the Activity (and so emit 'background')
// without the user leaving, and those must not end the take (GOO-482). The same pause
// stops JS timers, so this timer only backs up the checks that do run while the app is
// away (see subscribeAppStateAutoStop). Cleared by every teardown path so a late fire
// can't detach a newer recording.
let armedAutoStopTimer: ReturnType<typeof setTimeout> | null = null;
// When the app left while the take was live, and how far the capture had got then; for a take
// that went live while the app was away, its commit (GOO-747). A take ended by that departure
// is cut at the mark: whatever came after was recorded while the user was elsewhere (silence,
// where the platform mutes a background app's mic, or a room the user has left) (GOO-742).
let departure: { readonly at: number; readonly mark: CaptureMark } | null = null;
let autoStopInFlight: Promise<void> | null = null;
let activeTakeMode: TakeMode = 'normal';
let screenAwakeHeld = false;
// Keep-awake tag held for the lifetime of a take. Without it the Android screen
// timeout (30 s default) pauses the Activity, which reads as 'background' and
// ended every take longer than half a minute on release builds — dev builds masked
// it because Expo's dev tools hold their own keep-awake (GOO-482).
const RECORDING_KEEP_AWAKE_TAG = 'goodparts.recording';
// Monotonic id for the current recording. Each recording's teardown paths
// capture this at detach time and no-op when it's stale, so a late auto-stop or
// finalize can't flip a newer recording's audio session.
let recordingGeneration = 0;
// Single-flight guard for startRecording: set synchronously before the first
// await so a fast double-tap / programmatic retry can't spin up a second mic
// stream and orphan the first (which would leak its interval + native work).
let startInFlight = false;
// Unlike isProcessingStop, this survives UI resets/new starts until every save settles.
let finalizationsInFlight = 0;
const signInRecordingHolds = new Set<symbol>();

/** Synchronous admission: no capture may begin between the pending count and session switch. */
export function holdRecordingForSignIn(): (() => void) | null {
  if (isRecordingActive() || finalizationsInFlight > 0) return null;
  const hold = Symbol();
  signInRecordingHolds.add(hold);
  return () => { signInRecordingHolds.delete(hold); };
}
// Set when stopRecording is called while a start is still in flight (capture not
// yet assigned). The in-flight start honors it and tears itself down instead of
// going live, so a stop tapped right after record isn't silently swallowed.
let stopRequested = false;
// The capture startRecording is currently opening, exposed only for the window
// between its creation and commit (`capture = active`) or abandonment. Lets a
// stopRecording that lands during that window stop the native stream immediately
// instead of merely flagging `stopRequested` and waiting for the first buffer (or
// CAPTURE_START_TIMEOUT_MS) to let the in-flight start() unwind on its own.
let startingCapture: ActiveCapture | null = null;
// Generation that most recently put the iOS audio session into record mode. A
// finalize restores the session ONLY when its own generation still owns it — the
// precise "who holds the live session right now" signal, so a stale finalize
// can't flip the session off under a newer recording. (LiveAudioStream is a
// singleton, but start drains any in-flight auto-stop first, so only one capture
// is ever live at a time.)
let audioSessionGeneration = 0;
// Prompt attribution for the CURRENT live recording, captured at START time and
// copied onto the transcription job at stop (so it reflects the prompt the user
// was answering when they began, not whatever is active when the background job
// later saves). Read at detach — covers auto-stop too.
let activePromptId: string | null = null;
/** The subject the LIVE take is reflecting on, captured at start beside
 *  {@link activePromptId} and cleared with it. Null for a free take (GOO-375). */
let activeSubject: ReflectSubjectRef | null = null;
/**
 * The account the LIVE take belongs to, captured when the user started recording and cleared
 * with {@link activePromptId}. Stamped onto the job at stop instead of reading the live uid
 * then: stopping, detaching and writing the WAV all await, so an account switch in that window
 * would otherwise stamp this take as the NEW account's — and the save names the job's account
 * to the server, which would then accept it (GOO-557).
 */
let activeOwnerUid: string | null = null;

/**
 * Where a take reports UI state. A per-take box rather than the callbacks themselves: the take's
 * timer, auto-stop and audio-focus hooks read through it when they fire, so
 * {@link adoptLiveRecording} can hand the take to a UI that mounted after it started (GOO-729).
 * Each start gets its own box, so a superseded take's late emits still reach only its own UI.
 */
interface TakeUi {
  onStateChange: (state: Partial<RecordingState>) => void;
  callbacks: StartRecordingCallbacks;
  /** The UI's own name for the take (a prompt card key), given at start and kept through adoption. */
  readonly takeKey: string | null;
}
/** The box of the most recent start; only meaningful while {@link isRecordingActive}. */
let latestTakeUi: TakeUi | null = null;

const AUDIO_SESSION_TIMEOUT_MS = 10_000;
const CAPTURE_START_TIMEOUT_MS = 15_000;

const whisperTranscriber = createWhisperTranscriber();

// Phase 1: whisper is the only implemented engine, so the selector always
// resolves to it. Phase 3 threads the user's stored choice in as the first arg.
function getActiveTranscriber(): Transcriber {
  switch (activeTranscriberId()) {
    case 'cloudAssemblyAI':
      return cloudAssemblyAITranscriber;
    case 'whisperOnDevice':
    default:
      return whisperTranscriber;
  }
}

setActiveTranscriberResolver(getActiveTranscriber);

/**
 * Warms the whisper model — kicks off the one-time download + init. Safe
 * to call from a splash / onboarding screen so the model is ready before
 * the user's first recording. No-op if already initialized.
 */
export async function prefetchWhisperModel(
  onDownloadProgress?: (fraction: number) => void
): Promise<void> {
  await getActiveTranscriber().prepare(onDownloadProgress);
}

/**
 * Emit a state update without letting a throwing consumer callback abort native
 * teardown. onStateChange is caller-supplied (React/Zustand setState) and can
 * throw on a render/selector error, so every emit must be isolated — otherwise
 * a throw mid-teardown leaks the mic stream or strands the iOS audio session.
 */
function safeNotify(
  onStateChange: (state: Partial<RecordingState>) => void,
  state: Partial<RecordingState>
): void {
  try {
    onStateChange(state);
  } catch (e) {
    // Never let teardown break: even the error report is wrapped, since a
    // throwing Sentry call here would re-propagate and skip native cleanup.
    try {
      Sentry.captureException(e, { tags: { flow: 'onStateChange' } });
    } catch {
      /* swallow — teardown must continue */
    }
  }
}

function liveHookDeps(
  active: ActiveCapture,
  myGen: number,
  onStateChange: (state: Partial<RecordingState>) => void,
  callbacks: LiveTakeCallbacks,
  mode: TakeMode,
): Parameters<typeof wireAudioFocus>[0] {
  return {
    mode,
    isLiveCapture: () => capture === active && myGen === recordingGeneration,
    onStateChange,
    safeNotify,
    callbacks,
    triggerAutoStop: (reason) => {
      void triggerAutoStop(reason, onStateChange, callbacks.onAutoStop);
    },
    refreshDuration: () => {
      trackedDuration = elapsedSeconds(takeStartedAt, Date.now());
      return trackedDuration;
    },
    getTakeStartedAt: () => takeStartedAt,
    getDeparture: () => departure,
    markDeparture: () => { departure = { at: Date.now(), mark: active.mark() }; },
    getWarnFired: () => warnFired,
    setWarnFired: (fired) => { warnFired = fired; },
    getAppStateLast: () => appStateLast,
    setAppStateLast: (state) => { appStateLast = state; },
    clearArmedAutoStop,
    getArmedAutoStopTimer: () => armedAutoStopTimer,
    setArmedAutoStopTimer: (t) => { armedAutoStopTimer = t; },
    latchFocusInterrupt: (type) => { pendingFocusInterrupt = type; },
  };
}

/**
 * GOO-500: drop the focus-change subscription and give transient audio focus
 * back so paused media can resume. Best effort; safe to call when never taken.
 */
function releaseAudioFocus(): void {
  pendingFocusInterrupt = null;
  if (audioFocusUnsub) {
    try { audioFocusUnsub(); } catch { /* best effort */ }
    audioFocusUnsub = null;
  }
  abandonRecordingFocus();
}

function clearArmedAutoStop(): void {
  if (armedAutoStopTimer) { clearTimeout(armedAutoStopTimer); armedAutoStopTimer = null; }
  departure = null;
}

/** Best-effort: a failed keep-awake must never fail the take. */
function holdScreenAwake(): void {
  screenAwakeHeld = true;
  activateKeepAwakeAsync(RECORDING_KEEP_AWAKE_TAG).catch((e) => {
    Sentry.captureException(e, { tags: { flow: 'keepAwakeActivate' } });
  });
}

function releaseScreenAwake(): void {
  screenAwakeHeld = false;
  deactivateKeepAwake(RECORDING_KEEP_AWAKE_TAG).catch((e) => {
    Sentry.captureException(e, { tags: { flow: 'keepAwakeDeactivate' } });
  });
}

function clearRecordingTimer(): void {
  if (timer) { clearInterval(timer); timer = null; }
}

/** Release resources shared by a completed, cancelled, or replaced live take. */
function releaseLiveRecordingResources(): void {
  clearRecordingTimer();
  if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
  releaseAudioFocus();
  clearArmedAutoStop();
  if (activeTakeMode === 'normal') releaseScreenAwake();
}

function resetRecorderState(): void {
  releaseLiveRecordingResources();
  capture = null;
  isProcessingStop = false;
  trackedDuration = 0;
  warnFired = false;
  activePromptId = null;
  activeSubject = null;
  activeOwnerUid = null;
  activeTakeMode = 'normal';
  appStateLast = 'active';
  // Clear any leftover auto-stop promise. If a prior recording's
  // finalize hangs (transcription stuck), leaving this set blocks the
  // next manual `stopRecording()` from running, silently losing the
  // new recording.
  autoStopInFlight = null;
}

async function restoreAudioSession(): Promise<void> {
  try {
    // Bounded: every caller awaits this, and a wedged native call here must not
    // latch a start guard or hang a teardown path (the enable call is bounded
    // for the same reason). Best-effort — failure is logged, not surfaced.
    await withTimeout(
      setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }),
      AUDIO_SESSION_TIMEOUT_MS,
      'audio session restore timed out'
    );
  } catch (e) {
    // Throw-proof: this runs in teardown/finally paths, so even the error report
    // is wrapped — a throwing Sentry call must not reject restoreAudioSession.
    try {
      Sentry.captureException(e, {
        tags: {
          module: 'recording',
          phase: 'teardown',
          operation: 'audio_mode_restore',
          flow: 'audioModeRestore',
        },
        level: 'warning',
      });
    } catch {
      /* best-effort restore; don't mask a successful transcription */
    }
  }
}

/**
 * Stop-path finalize (fast, no transcribe await). Detaches capture, frees the
 * audio session, writes the WAV, enqueues a background job, and emits the
 * optimistic pending card — then returns. The record button goes idle instantly;
 * transcription runs later in {@link drainTranscriptions}.
 *
 * Transcription is decoupled from the session, so the generation model
 * (`owns()`) now guards ONLY the live-session concerns — the audio-session
 * restore and any transient UI error emit — never the enqueue (a superseded stop
 * still persists its audio; the job's jobId-scoped WAV can't collide).
 */
async function finalizeRecording(
  activeCapture: ActiveCapture,
  capturedDuration: number,
  promptId: string | null,
  subject: ReflectSubjectRef | null,
  onStateChange: (state: Partial<RecordingState>) => void,
  gen: number,
  ownerUid: string | null,
  ui: TakeUi,
  ending: TakeEnding,
): Promise<boolean> {
  finalizationsInFlight += 1;
  let saved = false;
  // Fresh check (not a snapshot): a newer recording may claim the live session
  // during the capture.stop() await. Keyed on audioSessionGeneration = "who holds
  // the live session right now".
  const owns = () => gen === audioSessionGeneration;
  try {
    // Hero returns to idle while the save remains protected by finalizationsInFlight.
    safeNotify(onStateChange, { isRecording: false, isTranscribing: false });
    const captured = await activeCapture.stop({ drain: ending.drain });
    const chunks = ending.trimTo ? chunksUpTo(captured, ending.trimTo) : captured;
    // Free the mic session immediately — but only if a newer recording hasn't
    // already claimed + re-enabled it (restoring then would flip it off under the
    // new live recording). The transcription enqueue below proceeds regardless.
    if (owns()) await restoreAudioSession();

    saved = await enqueueTranscription(chunks, capturedDuration, promptId, subject, onStateChange, owns, ownerUid);
  } catch (e) {
    const err = e as { message?: string; code?: string };
    if (__DEV__) {
      console.error('[goodparts] stop/enqueue failed:', {
        message: err?.message ?? String(e),
        code: err?.code,
        name: (e as Error)?.name,
      });
    }
    Sentry.captureException(e, { tags: { flow: 'stopRecording', code: err?.code } });
    // Only surface to the user if we still own the UI — a superseded finalize
    // must not flip the newer live recording out of its recording state. Save copy, not the
    // exception's own text: this is a native stop or file write, and nothing was transcribed
    // yet (GOO-754). Sentry has the exception above.
    if (owns()) {
      safeNotify(onStateChange, {
        error: SAVE_FAILED_MESSAGE,
        isRecording: false,
        isTranscribing: false,
      });
    }
  } finally {
    finalizationsInFlight -= 1;
    isProcessingStop = false;
  }
  // Not gated on owns(): the take's outcome is its own, whoever holds the session now.
  try {
    ui.callbacks.onSaveSettled?.(ui.takeKey, saved);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'saveSettledCallback' } });
  }
  return saved;
}

/** How a stopping take is closed: where it is cut, and whether to wait for Android's drain. */
interface TakeEnding {
  /** The departure mark when the app's leaving ended it; everything after is dropped. */
  readonly trimTo: CaptureMark | null;
  readonly drain: boolean;
}

/**
 * Read at detach, before its release clears the departure. The drain is skipped unless the
 * app is in the foreground: Android pauses JS timers while it is not, so the drain's timer
 * would hold the save, with the take only in memory, until the app came back (GOO-742). The
 * buffer it would catch is a fraction of a second, and past the cut when there is one. A
 * drain that starts in the foreground ends early if the app leaves during it (GOO-747).
 */
function takeEnding(): TakeEnding {
  return {
    trimTo: departure ? departure.mark : null,
    drain: departure === null && appStateLast === 'active',
  };
}

function detachRunningCapture(): {
  activeCapture: ActiveCapture;
  capturedDuration: number;
  gen: number;
  promptId: string | null;
  subject: ReflectSubjectRef | null;
  ownerUid: string | null;
  ui: TakeUi;
  ending: TakeEnding;
} | null {
  if (!capture) return null;
  const detached = {
    activeCapture: capture,
    // To the departure when there is one: the take is cut there.
    capturedDuration: elapsedSeconds(takeStartedAt, departure ? departure.at : Date.now()),
    ending: takeEnding(),
    gen: recordingGeneration,
    promptId: activePromptId,
    subject: activeSubject,
    ownerUid: activeOwnerUid,
    // A live capture was committed by the start that set this box, and a newer start replaces
    // the capture synchronously with its own box, so the box here is always this take's.
    ui: latestTakeUi as TakeUi,
  };
  capture = null;
  isProcessingStop = true;
  releaseLiveRecordingResources();
  return detached;
}

async function triggerAutoStop(
  reason: AutoStopReason,
  onStateChange: (state: Partial<RecordingState>) => void,
  onAutoStop: (result: RecordingResult | null, reason: AutoStopReason, saved: boolean) => void
): Promise<void> {
  if (autoStopInFlight) return;
  const detached = detachRunningCapture();
  if (!detached) return;

  addAppBreadcrumb('recording', 'Recording auto-stopped', {
    durationSec: detached.capturedDuration,
    reason,
  });

  let saved = false;
  autoStopInFlight = finalizeRecording(
    detached.activeCapture,
    detached.capturedDuration,
    detached.promptId,
    detached.subject,
    onStateChange,
    detached.gen,
    detached.ownerUid,
    detached.ui,
    detached.ending,
  ).then((settled) => {
    saved = settled;
  }).finally(() => {
    autoStopInFlight = null;
  });

  await autoStopInFlight;
  // The entry is saved by the background worker (onTranscribed), not here — the
  // auto-stop finalize only enqueues. onAutoStop fires with `null` so the caller
  // can surface a "recording saved, transcribing…" hint without a result.
  try {
    onAutoStop(null, reason, saved);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'autoStopCallback' } });
  }
}

/** Synchronous guard also covers native startup before React receives recording state. */
export function isRecordingActive(): boolean {
  return startInFlight || capture !== null;
}

/**
 * Hand the live (or still-starting) take to a UI that mounted after it began, and return the
 * state that UI should show now; null when no take is live or starting. App Lock unmounts
 * RecordingProvider the moment the app leaves the foreground, but an Android take keeps
 * capturing through its auto-stop grace (and an Eyes-closed take through a screen-off), so the
 * remounted flow would otherwise sit idle with no stop control while the mic runs, and a
 * second record tap would replace the take without saving it (GOO-729). While the app stays
 * locked, the lock screen holds the take instead, so it can still be stopped (GOO-738).
 *
 * The last caller wins and there is no way to hand the take back, so each UI adopts once, in a
 * layout effect on mount, and never from a cleanup or a promise continuation: that keeps the
 * provider's adoption on unlock the final one (see useLockScreenTake).
 */
export function adoptLiveRecording(
  onStateChange: (state: Partial<RecordingState>) => void,
  callbacks: StartRecordingCallbacks = {},
): Partial<RecordingState> | null {
  const ui = latestTakeUi;
  if (!ui || !isRecordingActive()) return null;
  ui.onStateChange = onStateChange;
  ui.callbacks = callbacks;
  return capture ? { isRecording: true, duration: trackedDuration } : { isRecording: false, duration: 0 };
}

export async function startRecording(
  onStateChange: (state: Partial<RecordingState>) => void,
  callbacks: StartRecordingCallbacks = {},
  promptId: string | null = null,
  subject: ReflectSubjectRef | null = null,
  takeKey: string | null = null,
): Promise<void> {
  // Single-flight: bail synchronously (BEFORE the first await) if a start is
  // already running. The UI's isRecording guard can't catch a fast double-tap
  // because isRecording only flips true partway through this function; without
  // this flag a second call would orphan the first capture's mic stream and
  // leak its forever-ticking interval.
  if (signInRecordingHolds.size > 0) {
    safeNotify(onStateChange, {
      error: 'Finish signing in before recording a new take.',
      isRecording: false,
    });
    return;
  }
  if (startInFlight) return;
  startInFlight = true;
  // Every emit from here on — including the take's timer, auto-stop and focus hooks — goes
  // through this take's UI box, so adoptLiveRecording can hand it to a remounted UI.
  const ui: TakeUi = { onStateChange, callbacks, takeKey };
  latestTakeUi = ui;
  const emit = (state: Partial<RecordingState>) => ui.onStateChange(state);
  const uiCallbacks: LiveTakeCallbacks = {
    onApproachingLimit: (secondsRemaining) => ui.callbacks.onApproachingLimit?.(secondsRemaining),
    onAutoStop: (result, reason, saved) => ui.callbacks.onAutoStop?.(result, reason, saved),
  };
  // Read before the first await, with the start guard: the account the user was in when they
  // tapped record. Everything below awaits permission, model preparation and the native start,
  // and a switch landing in there must not re-attribute the take (GOO-557).
  const ownerAtStart = activeUid();
  // Likewise the app state at the tap: the commit compares with it (GOO-747).
  const appStateAtTap = AppState.currentState;
  // New recording generation. Teardown side-effects capture this and no-op once
  // a newer recording supersedes them, so a stale finalize/auto-stop can't flip
  // this recording's audio session.
  const myGen = ++recordingGeneration;
  const takeMode: TakeMode = isEyesClosedRecordingEnabled() ? 'eyes-closed' : 'normal';
  // Captured locally so the catch tears down THIS call's capture, never the
  // module global (which a later recording could legitimately own).
  let active: ActiveCapture | null = null;

  // Clear any stale cancel request from a prior cycle so it can't abort this
  // deliberate start before honoring a genuinely new one below.
  stopRequested = false;

  try {
    if (capture) {
      // Fire-and-forget the prior capture's stop(): awaiting a hung native stop()
      // here would wedge startInFlight true and brick all future recordings. The
      // generation bump above makes its finalize no-op, so it can't corrupt this
      // recording.
      const prev = capture;
      capture = null;
      prev.stop().catch((e) => Sentry.captureException(e, { tags: { flow: 'recordingTeardown' } }));
    }

    if (isProcessingStop) {
      // stopRecording crashed before its finally block could clear this flag.
      isProcessingStop = false;
    }
    // Let any in-flight auto-stop finalize DRAIN before we enable record mode, so
    // its capture.stop() frees the singleton mic stream and its
    // restoreAudioSession() (allowsRecording:false) lands BEFORE our
    // setAudioModeAsync(true) — instead of racing it. Bounded: a hung whisper
    // transcribe must not latch startInFlight true. If it times out, the
    // generation guard still keeps the late orphan from flipping our session.
    const pendingAutoStop = autoStopInFlight;
    autoStopInFlight = null;
    const prepared = await prepareRecordingStart({
      drainPendingAutoStop: () => drainAutoStopPromise(pendingAutoStop),
      getActiveTranscriber,
      contextReadyTimeoutMs: CONTEXT_READY_TIMEOUT_MS,
      claimAudioSession: (gen) => { audioSessionGeneration = gen; },
      myGen,
    });
    if (!prepared.ok) {
      // Clear isRecording/isTranscribing too: a just-superseded finalize may have
      // emitted isTranscribing:true and skipped its own reset (it no longer owns
      // the session), so this new start is now the UI owner and must land a
      // terminal state — otherwise the UI stays stuck "transcribing".
      safeNotify(emit, { error: MIC_DENIED_ERROR, isRecording: false, isTranscribing: false });
      return;
    }

    active = createPcmCapture((level) => {
      // Ignore startup, draining buffers, and callbacks from a superseded take.
      if (capture === active && myGen === recordingGeneration) {
        safeNotify(emit, { audioLevel: { level, at: Date.now() } });
        // Only reached once the take is committed, after `hooks` below is assigned.
        enforceLiveDeadlines(hooks);
      }
    });
    startingCapture = active;

    // Reset UI + counters BEFORE starting capture.
    trackedDuration = 0;
    warnFired = false;
    clearRecordingTimer();
    if (appStateSubscription) { appStateSubscription.remove(); appStateSubscription = null; }
    releaseAudioFocus();
    clearArmedAutoStop();
    appStateLast = startAppStateBaseline(appStateAtTap, AppState.currentState);
    // GOO-500 (Android; 'unavailable' elsewhere): take transient audio focus
    // BEFORE capture starts so other media pauses instead of playing into the
    // first moments of the take, and the API 29+ silenced-recording callback is
    // registered before any audio flows (a take started mid-call is silenced
    // from its very first buffer). Every failure/teardown path below runs
    // releaseAudioFocus(), so a failed start cannot leak the focus.
    pendingFocusInterrupt = null;
    const hooks = liveHookDeps(active, myGen, emit, uiCallbacks, takeMode);
    audioFocusUnsub = wireAudioFocus(hooks);

    // Bounded like the other native awaits — a wedged start() must not latch
    // startInFlight true and brick the mic button (the finally clears it).
    // `capture` is intentionally NOT assigned until AFTER this resolves: a stop
    // tapped during start() then finds no live capture, routes through the
    // stopRequested path, and is honored below instead of detaching a
    // half-started recording and leaking its (not-yet-wired) timer/listener.
    await withTimeout(
      active.start(),
      CAPTURE_START_TIMEOUT_MS,
      'Could not start recording. Please try again.'
    );
    // Ownership of this capture is decided below (committed or torn down) —
    // stopRecording's cancel-during-startup path no longer has anything to reach.
    startingCapture = null;

    // If stop was tapped while we were still starting up, honor it now instead of
    // going live: tear down the just-started capture and report stopped.
    if (stopRequested) {
      stopRequested = false;
      await active.stop().catch(() => { /* best effort */ });
      resetRecorderState();
      await restoreAudioSession();
      safeNotify(emit, { isRecording: false, isTranscribing: false, partialTranscript: '' });
      return;
    }

    // Commit: claim the capture and wire the timer + AppState listener as one
    // synchronous block (no await between), so there's no window where the
    // recording is live but its lifecycle hooks aren't installed. Stash the
    // prompt attribution now so stop/auto-stop can copy it onto the job.
    capture = active;
    activePromptId = promptId;
    activeSubject = subject;
    activeOwnerUid = ownerAtStart;
    if (screenAwakeHeld) releaseScreenAwake();
    activeTakeMode = takeMode;
    if (takeMode === 'normal') holdScreenAwake();
    takeStartedAt = Date.now();
    timer = startDurationTimer(hooks);
    appStateSubscription = subscribeAppStateAutoStop(hooks);

    // Lifecycle hooks are installed before any callback can stop the live take.
    // The app may have left while start() resolved, with no listener yet to hear it (GOO-747).
    syncAppStateAtCommit(hooks);
    // It stopped an iOS take there, and emitted its idle state; never report it live after.
    if (!hooks.isLiveCapture()) return;
    if (pendingFocusInterrupt !== null) {
      // A stop-worthy focus event fired while start() was still resolving.
      const type = pendingFocusInterrupt;
      pendingFocusInterrupt = null;
      addAppBreadcrumb('recording', 'Recording interrupted by audio focus loss', { type });
      void triggerAutoStop(focusStopReason(type, departure !== null), emit, uiCallbacks.onAutoStop);
      return;
    }
    safeNotify(emit, { isRecording: true, isTranscribing: false, duration: 0, partialTranscript: '', error: null });
    addAppBreadcrumb('recording', 'Recording started');

  } catch (e) {
    // Stop the capture THIS call created (not the module global) so its mic
    // stream can't leak if start() partially succeeded. Fire-and-forget: awaiting
    // a hung stop() would keep startInFlight latched true (it's cleared in
    // finally). The generation guard neutralizes any late finalize.
    if (active) active.stop().catch(() => { /* best effort */ });
    Sentry.captureException(e, { tags: { flow: 'startRecording' } });
    // startInFlight prevents a newer start from owning this state.
    resetRecorderState();
    // If the session was switched into record mode before the failure, restore
    // it so playback isn't stuck in "recording allowed" mode.
    await restoreAudioSession();
    // A cancel during startup already told the user the take is gone (via
    // stopRecording's own idle notify) — mic init failing on top of that is not
    // a user-facing error, just the cancel racing the native start. Mirror the
    // no-error teardown the `stopRequested` branch above uses when start()
    // resolves cleanly.
    if (stopRequested) {
      stopRequested = false;
      safeNotify(emit, { isRecording: false, isTranscribing: false, partialTranscript: '' });
    } else {
      // Land a terminal state even when capture failed before becoming live.
      safeNotify(emit, {
        error: normalizeRecordingError(e, 'Failed to start recording'),
        isRecording: false,
        isTranscribing: false,
      });
    }
  } finally {
    startInFlight = false;
    startingCapture = null;
  }
}

export async function stopRecording(
  onStateChange: (state: Partial<RecordingState>) => void
): Promise<RecordingResult | null> {
  // If an auto-stop is already finishing the recording, await it for sequencing
  // but return null — its onAutoStop already persisted via the hook layer.
  if (autoStopInFlight) {
    try {
      await autoStopInFlight;
    } catch {
      // already logged in finalizeRecording's catch
    }
    return null;
  }

  const detached = detachRunningCapture();
  if (!detached) {
    if (startInFlight) {
      // A start is mid-flight but hasn't assigned its capture yet. Don't touch the
      // shared globals it's initializing — instead flag the cancel so the in-flight
      // start tears itself down once started instead of going hot. Also stop the
      // native stream directly rather than only setting the flag: without this,
      // the mic stays open (and chunks keep buffering) until the in-flight
      // active.start() sees its first real buffer or CAPTURE_START_TIMEOUT_MS
      // fires, even though the UI already reads as cancelled. `stop()` is
      // idempotent per capture, so the in-flight start's own teardown call below
      // is safe to also run.
      stopRequested = true;
      if (startingCapture) {
        const cancelled = startingCapture;
        await cancelled.stop().catch((e) => {
          Sentry.captureException(e, { tags: { flow: 'recordingCancelDuringStart' } });
        });
      }
    } else if (!isProcessingStop) {
      // Don't reset while a finalize is in flight (isProcessingStop) — the
      // in-flight finalize clears state when it ends.
      resetRecorderState();
    }
    safeNotify(onStateChange, { isRecording: false });
    return null;
  }

  addAppBreadcrumb('recording', 'Recording stopped', {
    durationSec: detached.capturedDuration,
  });
  // Fast path: finalize writes the WAV + enqueues, then returns (no transcribe
  // await). The result is delivered later via the background worker's
  // onTranscribed callback, so there's no RecordingResult to return here.
  await finalizeRecording(
    detached.activeCapture,
    detached.capturedDuration,
    detached.promptId,
    detached.subject,
    onStateChange,
    detached.gen,
    detached.ownerUid,
    detached.ui,
    detached.ending,
  );
  return null;
}

export function releaseWhisper(): void {
  getActiveTranscriber().release();
}

/** True while the single-flight worker is actively transcribing a job. */
export function isTranscriptionInFlight(): boolean {
  return queueRuntime.transcribeInFlight;
}
