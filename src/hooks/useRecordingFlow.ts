// Why this hook is excluded from coverage (see `package.json`
// `collectCoverageFrom` list): it composes `useState` + native-touching
// services (`startRecording`/`stopRecording`) + AppState side effects.
// Every branch decision the hook makes is delegated to pure helpers that
// ARE covered: `autoStopHint`, `formatApproachingLimitMessage`,
// `emptyFlowMessage`, `normalizeRecordingError`, and `extractTranscription`.
// The hook itself is thin glue; `__tests__/useRecordingFlow.test.ts` covers
// adopting a take across a remount (GOO-729), and a failed save carried to the next mount
// (GOO-753).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import * as Haptics from 'expo-haptics';
import type { RecordingLevel } from '../services/recordingLevel';

import {
  adoptLiveRecording,
  configureTranscription,
  startRecording,
  stopRecording,
  type RecordingResult,
  type RecordingState,
  type StartRecordingCallbacks,
} from '../services/recording';
import {
  emptyFlowMessage,
  formatApproachingLimitMessage,
  autoStopHint,
} from '../services/recordingFlowMessages';
import type { PendingTranscription } from '../store/pendingTranscriptions';
import type { ReflectSubjectRef } from '../data/reflectSubject';
import type { UnsentLetterAddressee } from '../services/unsentLetterAddressee';
import type { ReportedAudioRoute } from '../services/entryResidency';

interface UseRecordingFlowOptions {
  /**
   * Persist a finished transcription. `promptId` flows from the job (captured at
   * record START), not a live ref read at save time. Throws on failure so the
   * background worker can route the take to a 'failed' card.
   */
  saveEntry: (
    transcription: string,
    duration: number,
    promptId: string | null,
    jobId: string,
    /** Idempotency key for submit_entry, derived from the persisted job by
     *  recording.ts so a Retry of the same take re-sends the identical value. */
    clientKey: string,
    /** What the take reflected on, or null. Same provenance as `promptId`: captured
     *  at record START and carried on the job, never read live at save time. */
    subject: ReflectSubjectRef | null,
    /** The account that recorded the take, from the job. Same provenance again, and for the
     *  same reason: the save must name this account, not the live one (GOO-557). */
    ownerUid: string | null,
    /** Who an unsent letter is addressed to, from the job; null for any other take (GOO-786). */
    addressee: UnsentLetterAddressee | null,
    /** The anonymous account a proven merge moved the take from, whose collection grant covers
     *  this save (GOO-918). Undefined for every other take. */
    consentMergedFrom?: string,
    /** How the phone transcribed the take, reported once the save returns its id (GOO-596). */
    audioRoute?: ReportedAudioRoute | null,
  ) => Promise<unknown>;
  /**
   * Store action: admit an audio-first entry from an already-uploaded WAV (a
   * long cloud take routed through the async transcription path). Mirrors
   * `saveEntry`'s shape but takes a Storage path instead of transcript text.
   */
  submitAudioEntry: (
    storagePath: string,
    duration: number,
    promptId: string | null,
    jobId: string,
    subject: ReflectSubjectRef | null,
    /** See saveEntry's `ownerUid`. */
    ownerUid: string | null,
    /** See saveEntry's `addressee`. */
    addressee: UnsentLetterAddressee | null,
  ) => Promise<unknown>;
  /** Store action: add/upsert the optimistic pending card when a job is enqueued. */
  addPendingTranscription: (pending: PendingTranscription) => void;
  /** Store action: flip a pending card to 'failed' (transcribe/timeout/no-speech/save). */
  failPendingTranscription: (jobId: string, error: string) => void;
  /** Store action: flip a pending card to 'offline' — a cloud take waiting for network. */
  markOfflineTranscription: (jobId: string) => void;
  /** Store action: flip a pending card to 'paused' — a cloud take held while cloud transcription
   *  is switched off on the server (GOO-1019). */
  markPausedTranscription: (jobId: string) => void;
  /** Store action: drop a pending card (successful save handoff, or Discard). */
  resolvePendingTranscription: (jobId: string) => void;
  /**
   * Read the CURRENT session uid. A getter, not a value: the background worker outlives
   * any single session, so this must be read when a job is stamped or drained rather than
   * captured at render.
   */
  currentUid: () => string | null;
  /**
   * Store action: reload entries. Needed by `onAlreadySubmitted`, which finishes a
   * handoff for an entry committed on a PREVIOUS run — nothing else on that path has
   * put it into local `entries`, and the card must not be dropped before it is there.
   */
  reloadEntries: () => Promise<void>;
  /**
   * A stopped take's save settled: `saved` is false when its WAV write or queue persist failed.
   * `takeKey` is the key handleMic was given for that take, so the outcome is this take's even
   * when a newer take has started since (GOO-731).
   */
  onTakeSettled: (takeKey: string | null, saved: boolean) => void;
  /**
   * Whether the live take is haptic-only (Eyes-closed): its sheet shows no hint text, so the
   * 30-minute warning is a Warning haptic instead (goodparts-jss, MOT-11). A getter, read when the
   * warning fires, which is long after the render that wired it. Omitted, no warning haptic.
   */
  isHapticOnly?: () => boolean;
}

interface RecordingFlow {
  stop: () => Promise<RecordingResult | null>;
  audioLevel: RefObject<RecordingLevel | null>;
  isRecording: boolean;
  duration: number;
  /** Retained for the record-hero shape; always '' — transcription happens off the session now. */
  partialTranscript: string;
  hint: string | null;
  error: string | null;
  /** Toggle the mic. On a fresh start, `promptId`, `subject` and a letter's `addressee` are
   *  stashed onto the take for save attribution, and `takeKey` names it in onTakeSettled. */
  handleMic: (
    promptId?: string | null,
    subject?: ReflectSubjectRef | null,
    takeKey?: string | null,
    addressee?: UnsentLetterAddressee | null,
  ) => Promise<void>;
  /** Drop the hint and error the last take or start left (an auto-stop, the time-limit
   *  warning, a failed save), as a new attempt begins. A fresh start does this itself. */
  clearStatus: () => void;
  /** A start a previous mount dispatched, still opening the mic when this mount adopted it (App
   *  Lock remounted the provider mid-start). True until that start settles: it records, fails or
   *  is cancelled, and each of those reports `isRecording`. RecordingProvider counts it as a take in
   *  flight, and answers it, since no tap on this mount did (GOO-732). */
  adoptedStartPending: boolean;
}

/**
 * A stopped take whose save failed after the flow that owned it had unmounted, so nothing showed
 * the failure (GOO-753). On iOS with App Lock on, one 'inactive' both locks the app and auto-stops
 * the take, so the lock screen never holds it and its save settles into the RecordingProvider App
 * Lock has just unmounted. Held here, at module level, for the next mount: the provider after
 * unlock. Only the latest failure is kept; the take the user left is the one they return to.
 */
interface UnseenFailedSave {
  readonly takeKey: string | null;
  readonly error: string;
}
let unseenFailedSave: UnseenFailedSave | null = null;

/**
 * React hook around `services/recording`. Owns the UI-facing state for
 * the record button and, once on mount, wires the background
 * transcription worker's callbacks into the store: a take is captured,
 * written to disk, and enqueued on stop; the worker transcribes it later
 * and hands the text back through `onTranscribed` to be saved. The record
 * button returns to idle the instant capture stops — "transcribing" lives in
 * the app top bar's peek region (ADR 014), not on any record control.
 */
export function useRecordingFlow({
  saveEntry,
  submitAudioEntry,
  addPendingTranscription,
  failPendingTranscription,
  markOfflineTranscription,
  markPausedTranscription,
  resolvePendingTranscription,
  reloadEntries,
  currentUid,
  onTakeSettled,
  isHapticOnly,
}: UseRecordingFlowOptions): RecordingFlow {
  const audioLevel = useRef<RecordingLevel | null>(null);
  const hapticRecording = useRef(false);
  const [isRecording, setIsRecording] = useState(false);
  const [duration, setDuration] = useState(0);
  const [partialTranscript, setPartialTranscript] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adoptedStartPending, setAdoptedStartPending] = useState(false);
  // The error as last set, readable from a take's callbacks after this flow has unmounted.
  const errorRef = useRef<string | null>(null);
  const mounted = useRef(false);

  const applyState = useCallback((s: Partial<RecordingState>) => {
    // Meter updates stay out of React state: only the waveform rerenders at 10 Hz.
    if (s.audioLevel !== undefined) audioLevel.current = s.audioLevel;
    if (s.isRecording !== undefined) {
      // Every way a start settles reports isRecording, so an adopted start has settled here.
      setAdoptedStartPending(false);
      audioLevel.current = null;
      if (s.isRecording && !hapticRecording.current) {
        hapticRecording.current = true;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
      } else if (!s.isRecording && hapticRecording.current) {
        hapticRecording.current = false;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      }
      setIsRecording(s.isRecording);
    }
    if (s.duration !== undefined) setDuration(s.duration);
    if (s.partialTranscript !== undefined) setPartialTranscript(s.partialTranscript);
    if (s.error !== undefined) {
      errorRef.current = s.error;
      setError(s.error);
    }
  }, []);

  // The background transcription worker OUTLIVES any single recording (a job can
  // finish after a newer recording started), so its callbacks are registered
  // ONCE at module level in recording.ts. We register through this ref so the
  // one-time closure always reads the LATEST saveEntry + store actions instead of
  // a stale render's copy — no re-registration churn.
  const wiring = useRef({
    saveEntry,
    submitAudioEntry,
    addPendingTranscription,
    failPendingTranscription,
    markOfflineTranscription,
    markPausedTranscription,
    resolvePendingTranscription,
    reloadEntries,
    currentUid,
    onTakeSettled,
    isHapticOnly,
  });
  wiring.current = {
    saveEntry,
    submitAudioEntry,
    addPendingTranscription,
    failPendingTranscription,
    markOfflineTranscription,
    markPausedTranscription,
    resolvePendingTranscription,
    reloadEntries,
    currentUid,
    onTakeSettled,
    isHapticOnly,
  };

  useEffect(() => {
    configureTranscription({
      onPending: (jobId, durationSec, promptId, createdAt, status = 'transcribing', subject = null) =>
        wiring.current.addPendingTranscription({
          jobId,
          durationSec,
          promptId,
          createdAt,
          status,
          // Only when it names something, so a card for a take about nothing has no key for it.
          ...(subject ? { subject } : {}),
        }),
      onTranscribed: async (text, durationSec, promptId, jobId, clientKey, subject, ownerUid, addressee, mergedFrom, audioRoute) => {
        // Resolve-after-insert: saveEntry inserts the real entry (submit_entry +
        // loadAll) and only THEN do we drop the pending card — same macrotask, no
        // awaited I/O between the two store writes — so React 18 batches "entry
        // present + card gone" into a single render (no double-show, no gap).
        await wiring.current.saveEntry(text, durationSec, promptId, jobId, clientKey, subject, ownerUid, addressee ?? null, mergedFrom, audioRoute ?? null);
        wiring.current.resolvePendingTranscription(jobId);
      },
      onFailed: (jobId, err) => wiring.current.failPendingTranscription(jobId, err),
      // Read through the ref so the worker always sees the LIVE uid. A job stamped by one
      // session must never be drained by another; see transcriptionQueue.isDrainableBy.
      currentUid: () => wiring.current.currentUid(),
      onOffline: (jobId) => wiring.current.markOfflineTranscription(jobId),
      onPaused: (jobId) => wiring.current.markPausedTranscription(jobId),
      // Same resolve-after-insert ordering as onTranscribed: the entry was already
      // committed on a previous run, so load it into `entries` FIRST and only then
      // drop the pending card. On the dominant path — relaunch after a kill — the
      // store starts empty, so resolving first would blank the take out of the feed.
      onAlreadySubmitted: async (jobId) => {
        await wiring.current.reloadEntries();
        wiring.current.resolvePendingTranscription(jobId);
      },
      onAudioUploaded: async (storagePath, durationSec, promptId, jobId, subject, ownerUid, addressee) => {
        // Same resolve-after-insert shape as onTranscribed: admit the
        // audio-first entry (submit_audio_entry + loadAll) first, THEN drop the
        // pending card — the entry is already in local `entries` by the time it
        // replaces the pending one. The store action does NOT subscribe to
        // Realtime itself (that would leak a channel it can never unsubscribe);
        // `usePipelineJobs` ref-counts the subscription for this entry off its
        // 'transcribing' status, exactly as for every other running entry.
        await wiring.current.submitAudioEntry(storagePath, durationSec, promptId, jobId, subject, ownerUid, addressee ?? null);
        wiring.current.resolvePendingTranscription(jobId);
      },
    });
  }, []);

  const clearStatus = useCallback(() => {
    const reset = emptyFlowMessage();
    errorRef.current = reset.error;
    setError(reset.error);
    setHint(reset.hint);
  }, []);

  // A take's hints, shared by a fresh start and by adopting a take a previous mount started.
  const takeCallbacks = useMemo<StartRecordingCallbacks>(() => ({
    onAutoStop: (_result, reason, saved) => {
      // A failed save keeps the error its stop reported: a "saving your entry" hint over a take
      // that was just lost would tell the user nothing needs redoing (GOO-731).
      if (!saved) return;
      // Cap/background auto-stop now enqueues the take like a manual stop and
      // saves it via onTranscribed, so surface a soft hint about WHY recording
      // ended (not a failure — the entry is queued and its pending card shows
      // the live transcribing state).
      setError(null);
      setHint(autoStopHint(reason));
    },
    onApproachingLimit: (secondsRemaining) => {
      setHint(formatApproachingLimitMessage(secondsRemaining));
      if (wiring.current.isHapticOnly?.()) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => undefined);
      }
    },
    onSaveSettled: (takeKey, saved) => {
      if (mounted.current) {
        wiring.current.onTakeSettled(takeKey, saved);
        return;
      }
      // Unmounted, and no other UI took the take over: its failure would show nowhere. The error
      // it emitted just before this, if any; a superseded take emits none, and shows none.
      if (!saved && errorRef.current) unseenFailedSave = { takeKey, error: errorRef.current };
    },
  }), []);

  // Declared before the effects below, so they run with it set.
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // App Lock unmounts this flow's provider as the app leaves the foreground, yet an Android take
  // keeps capturing through its auto-stop grace (an Eyes-closed take through a screen-off).
  // Remounting idle would hide the sheet and its stop control while the mic runs, and a record
  // tap would then replace the take without saving it — so take over any take still live
  // (GOO-729), from the lock screen that held it while locked (GOO-738). A layout effect, so the
  // sheet is there on the first painted frame after unlock, and so this adoption lands after
  // the lock screen's last one.
  useLayoutEffect(() => {
    const live = adoptLiveRecording(applyState, takeCallbacks);
    if (!live) return;
    // Its start already buzzed on the mount that began it.
    if (live.isRecording) hapticRecording.current = true;
    applyState(live);
    // After applyState, which clears it: a start still opening the mic is in flight here too.
    if (!live.isRecording) setAdoptedStartPending(true);
  }, [applyState, takeCallbacks]);

  // Show a failure no mount saw, and report it as the take's outcome, so RecordingProvider speaks
  // it (useFailedSaveAnnouncement) and the prompt screen marks its card (GOO-753). Once only.
  useLayoutEffect(() => {
    const unseen = unseenFailedSave;
    if (!unseen) return;
    unseenFailedSave = null;
    applyState({ error: unseen.error });
    wiring.current.onTakeSettled(unseen.takeKey, false);
  }, [applyState]);

  const handleMic = useCallback(
    async (
      promptId: string | null = null,
      subject: ReflectSubjectRef | null = null,
      takeKey: string | null = null,
      addressee: UnsentLetterAddressee | null = null,
    ) => {
      if (isRecording) {
        // Fast stop: recording.ts writes the WAV, enqueues the job, and frees the
        // mic immediately. Transcription + save run in the background worker (wired
        // above), so there is no result to persist here — the record controls go idle now.
        await stopRecording(applyState);
        return;
      }

      clearStatus();
      setDuration(0);

      await startRecording(applyState, takeCallbacks, promptId, subject, takeKey, addressee);
    },
    [isRecording, applyState, clearStatus, takeCallbacks],
  );

  const stop = useCallback(() => stopRecording(applyState), [applyState]);
  return { isRecording, duration, partialTranscript, hint, error, handleMic, clearStatus, stop, audioLevel, adoptedStartPending };
}
