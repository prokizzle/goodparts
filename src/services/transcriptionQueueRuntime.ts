import type { ReportedAudioRoute } from './entryResidency';
import {
  initialQueueState,
  type QueueState,
  type TranscriptionJob,
} from './transcriptionQueue';
import type { DiscardOutcome } from './transcriptionDiscard';
import type { MergedTakeOwner } from './mergedTakeOwners';
import type { TranscriptionCallbacks } from './recording';

// AsyncStorage key for the durable transcription queue — the set of every
// enqueued job not yet successfully saved or explicitly discarded. Value is
// JSON.stringify(TranscriptionJob[]); no separate persistence DTO.
export const TRANSCRIPTION_QUEUE_KEY = 'goodparts.transcriptionQueue.v1';
// Bound the Storage upload for a long (async-path) cloud take. This leg runs
// inside the SAME single-flight lock as whisper transcription: an unbounded
// upload would wedge every later queued job — including unrelated short
// on-device takes — until the OS/network eventually gives up on its own. The
// WAV is raw 16 kHz mono PCM (~32 KB/s), so the async path (jobs at/above
// ASYNC_TRANSCRIPTION_THRESHOLD_SEC = 180s) uploads ~5.76 MB at minimum, up to
// ~57 MB for a full RECORDING_MAX_DURATION_SEC (30 min) take. 10 minutes is
// generous for that range — even a slow mobile connection sustaining as little
// as ~100 KB/s finishes the largest take in well under 10 minutes — while still
// eventually freeing a genuinely stalled upload back to the failure path
// (WAV + persisted job retained for Retry) instead of hanging forever.
export const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;
// Bound the orphan-audio cleanup delete (see discardUploadedAudio). It runs on
// an already-failing path inside the single-flight lock, so it gets a short
// leash: the job is going to the failure path either way, and a wedged delete
// must not hold up every later queued job just to tidy one object. Short enough
// to be invisible, long enough for a single Storage DELETE on a slow link.
export const AUDIO_CLEANUP_TIMEOUT_MS = 15_000;
// Bound the native/network awaits in startRecording so a stall can't leave
// startInFlight latched true forever (which would brick the mic button). The
// model download itself is NOT bounded here — it's warmed in the background by
// RecordingProvider + onboarding (and the record affordance gates on readiness), so a
// slow ensureContext() at record time means something is wrong and the user should get
// a retryable error, not a hang.
export const CONTEXT_READY_TIMEOUT_MS = 60_000;

/**
 * Shared mutable transcription-queue state. Exported as a single object so
 * TypeScript allows cross-module mutation (individual `export let` bindings are
 * readonly to importers).
 */
export const queueRuntime = {
  queueState: initialQueueState() as QueueState,
  persistedJobs: [] as TranscriptionJob[],
  transcriptionSeq: 0,
  transcribeInFlight: false,
  transcriptionCallbacks: null as TranscriptionCallbacks | null,
  startupPromise: null as Promise<void> | null,
  discardsInFlight: new Map<string, Promise<DiscardOutcome>>(),
  /**
   * Takes being settled after this phone confirmed their entry's delete, by jobId (GOO-1051). Set
   * synchronously before the settle's first await and cleared when it ends, so a Retry or a resume
   * in that window leaves the take to the settle (see heldFromRequeue). Memory only.
   */
  settlesInFlight: new Map<string, Promise<boolean>>(),
  mergedOwners: [] as readonly MergedTakeOwner[],
  mergedOwnersChain: Promise.resolve(true) as Promise<boolean>,
  consentWaiting: new Set<string>(),
  /**
   * Transcripts produced on this run whose save has not landed yet, by jobId (GOO-918). A save
   * refused because the grant could not be checked retries with this text instead of transcribing
   * (and, on the cloud engine, paying for) the same audio again. Memory only, so it lives on the
   * device and goes with the process; the save still checks the grant every time.
   */
  heldTranscripts: new Map<string, string>(),
  /**
   * How each held transcript was produced, by jobId (GOO-596), so a retried save reports the
   * transcriber that made the text rather than whichever one is active now. Released with it.
   */
  heldTranscriptRoutes: new Map<string, ReportedAudioRoute | null>(),
  /**
   * Consecutive server collection-grant refusals per take, by jobId (GOO-1020). Each one defers the
   * take as `unknown`, and the gate before the next try reads the device's grant as fine, so
   * without a count a take the server keeps refusing would retry forever. Memory only.
   */
  serverGrantRefusals: new Map<string, number>(),
  stopConsentListener: null as (() => void) | null,
  persistChain: Promise.resolve() as Promise<void>,
  persistedJobsUnreadable: false,
  persistedJobsLoaded: false,
  wavListingUnreadable: false,
  // Set by the startup load of the merged-owner list: true when the stored value could not be
  // read or was not a list at all. The list is then EMPTY in memory while the queue still reads
  // fine, so the sign-in safety count cannot tell a proven-merged take from a foreign one and
  // must answer "unknown" rather than filter it away (GOO-591).
  mergedOwnersUnreadable: false,
  reconnectSub: null as { remove: () => void } | null,
  retryTimer: null as ReturnType<typeof setTimeout> | null,
  workerJob: null as {
    jobId: string;
    released: Promise<void>;
    release: () => void;
    controller: AbortController;
  } | null,
};

/** Stringified monotonic counter: "1", "2", "3", … (deterministic id source). */
export function nextJobId(): string {
  return String(++queueRuntime.transcriptionSeq);
}

/** One more server collection-grant refusal for `jobId`; resolves how many in a row there have been. */
export function countServerGrantRefusal(jobId: string): number {
  const count = (queueRuntime.serverGrantRefusals.get(jobId) ?? 0) + 1;
  queueRuntime.serverGrantRefusals = new Map(queueRuntime.serverGrantRefusals).set(jobId, count);
  return count;
}

/** The take's run of server collection-grant refusals is over: it ended some other way, or was parked. */
export function clearServerGrantRefusals(jobId: string): void {
  if (!queueRuntime.serverGrantRefusals.has(jobId)) return;
  const next = new Map(queueRuntime.serverGrantRefusals);
  next.delete(jobId);
  queueRuntime.serverGrantRefusals = next;
}

/** The take's transcript is no longer needed on this run: it was saved, failed or discarded. */
export function releaseHeldTranscript(jobId: string): void {
  if (queueRuntime.heldTranscriptRoutes.has(jobId)) {
    queueRuntime.heldTranscriptRoutes = new Map([...queueRuntime.heldTranscriptRoutes].filter(([id]) => id !== jobId));
  }
  if (!queueRuntime.heldTranscripts.has(jobId)) return;
  queueRuntime.heldTranscripts = new Map([...queueRuntime.heldTranscripts].filter(([id]) => id !== jobId));
}

/**
 * The takes no Retry or resume may queue again: one being discarded, or one being settled after
 * its entry's delete (GOO-1051). A live view, read when each check runs.
 */
export function heldFromRequeue(): Pick<ReadonlySet<string>, 'has'> {
  return {
    has: (jobId: string) => queueRuntime.discardsInFlight.has(jobId) || queueRuntime.settlesInFlight.has(jobId),
  };
}
