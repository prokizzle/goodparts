import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { Alert, Modal } from 'react-native';
import { useRecordingFlow } from '../../hooks/useRecordingFlow';
import { useJournalStore } from '../../store/journalStore';
import { resumeTranscriptionForSession } from '../../services/recording';
import { useRevenueCat } from '../../revenuecat/provider';
import { PaywallView } from '../PaywallView';
import { shouldBlockRecordingForTrial } from '../../data/trial';
import { admitWhilePurchaseSyncs, type PurchaseSyncDeps } from '../../services/purchaseSyncAdmission';
import type { ReflectSubject, ReflectSubjectRef } from '../../data/reflectSubject';
import type { UnsentLetterAddressee } from '../../services/unsentLetterAddressee';
import type { PendingTranscription } from '../../store/pendingTranscriptions';
import { useWhisperModelPreparation } from '../../hooks/useWhisperModelPreparation';
import { recordModelStatus } from './recordModelStatus';
import { RecordModal } from './RecordModal';
import { RecordingSheet } from './RecordingSheet';
import { shouldShowRecordingSheet } from './recordingSheetState';
import { formatRecordingDuration } from '../../services/recordingFlowMessages';
import { isRecordingActive, markJobSubmitted, workerJobSignal } from '../../services/recording';
import { TranscriptionConsentModal } from './TranscriptionConsentModal';
import {
  activeTranscriberId,
  ON_DEVICE_TRANSCRIPTION_SELECTABLE,
} from '../../services/transcription/registry';
import { cloudConsentGrantedAtFor, shouldPromptCloudConsent } from '../../services/transcriptionPreferenceState';
import {
  bindUnboundCloudConsent,
  cachedTranscriptionPreference,
  saveCloudConsent,
  saveTranscriptionChoice,
} from '../../services/transcriptionPreference';
import { syncConsentLedger } from '../../services/consentLedger';
import { journalHistory, sessionSourceFor } from '../../services/funnelEventProps';
import { trackFirstSessionCompleted, trackFirstSessionStarted } from '../../services/funnelMetrics';
import type { PaywallSource, SessionSource } from '../../services/posthogEvents';
import { declineCloudConsent } from './consentDecline';
import { promptToRetire } from './promptRetirement';
import { forgetTakeOutcome, settleTakeOutcome, type TakeOutcomes } from './takeOutcomes';
import { useResetOnAccountChange } from '../../hooks/useResetOnAccountChange';
import { useFailedSaveAnnouncement } from '../../hooks/useFailedSaveAnnouncement';
import { useOrphanedStartAnnouncement } from '../../hooks/useOrphanedStartAnnouncement';
import type { RecordTapOutcome } from '../journal/recordStatusAnnouncement';
import { isEyesClosedRecordingEnabled } from '../../services/eyesClosedMode';

/**
 * The gate that refused a record tap, as BeginRecordOptions.onRefused reports it:
 * - `model`: the on-device voice model is not ready. The provider raises its status (preparing,
 *   or a failed download) in the same render, and that status is the tap's only feedback.
 * - `paywall`: the trial is used up, and the paywall opens.
 * - `consent`: a cloud take has no consent yet, and the consent sheet opens holding the take.
 * The paywall and the consent sheet are their own feedback: neither raises a status.
 */
export type RecordRefusal = 'model' | 'paywall' | 'consent';

interface BeginRecordOptions {
  /** Run when a fresh start is dispatched — gate + single-start guard passed — on the tap or
   *  later on the consent sheet's Accept (home and the prompt screen speak a start that then
   *  fails). Not run for a stop, a blocked gate, or an in-flight start. The async native start
   *  may still fail afterward. */
  onStart?: () => void;
  /** Run when a gate refuses the tap, with the gate (RecordRefusal), so home and the prompt
   *  screen speak only a status the tap raised (PR #554). Not run for a stop, or for a start
   *  already in flight: that take answers the tap. A take the consent sheet holds is refused
   *  here on the tap, then reported through onStart if Accept starts it. */
  onRefused?: (reason: RecordRefusal) => void;
  /**
   * The key of the prompt card this take answers (`promptOptionKey`), published as
   * `activePromptKey` while the take is in flight. Omitted for a take that answers no listed
   * prompt: Speak freely, or a reflection.
   */
  promptKey?: string;
  /**
   * Text of the prompt this take answers, echoed on the recording sheet. Passed by the
   * caller rather than resolved from the store by id: the home tab's prompt cards also offer
   * local prompts with no server id, and an id lookup would show nothing for those.
   */
  promptText?: string;
  /**
   * What this take is a reflection on, if anything. Captured at dispatch and handed to
   * the recorder, which carries it on the persisted job all the way to submit_entry —
   * the take outlives the modal that knew the subject (GOO-375).
   */
  subject?: ReflectSubjectRef | null;
  /**
   * Who this take is addressed to when it is an unsent letter (GOO-786). Captured at dispatch and
   * carried on the persisted job to the letter RPC, exactly as {@link subject} is. Validate it with
   * validateUnsentLetterAddressee first; the drain re-validates and drops anything invalid. The
   * unsent-letter screen (app/letter.tsx, GOO-787) sets it.
   */
  addressee?: UnsentLetterAddressee | null;
  /** Use the compact, non-waveform recording surface for eyes-closed entry points. */
  hapticOnly?: boolean;
}

interface RecordingContextValue {
  recording: boolean;
  duration: number;
  partialTranscript: string;
  error: string | null;
  hint: string | null;
  /** Toggle the mic (start when idle / stop when recording), behind the trial gate
   *  and the single-start guard. `promptId` attributes the take on save, and the
   *  provider retires that server prompt when the take stops and again when it is
   *  queued (GOO-318), whichever screen started it and whether or not that screen,
   *  or the provider itself, is still mounted. Returns
   *  true when a fresh start was DISPATCHED (passed the gate + single-start guard);
   *  the async native start may still fail. Returns false for a stop, a blocked
   *  gate, or a start already in flight — callers key per-take state off that.
   *  opts.onRefused says which gate blocked it. Every attempt past the single-start
   *  guard first clears the hint and error the last take left. */
  beginRecord: (promptId: string | null, opts?: BeginRecordOptions) => boolean;
  /** Review consent for saved audio without starting a new recording. */
  reviewCloudConsent: () => void;
  /** Open the reflect-record modal on a subject — an insight, part, mention or
   *  entry (GOO-317, generalised in GOO-375). */
  openReflectRecord: (subject: ReflectSubject) => void;
  /**
   * True while a take owns the mic — either running, or dispatched and not yet flipped
   * to `recording`, including a start a previous mount dispatched that this one adopted
   * still opening the mic (App Lock's remount, GOO-732).
   *
   * The exact condition `openReflectRecord` refuses on, exposed so a control cannot
   * disagree with the guard it is meant to reflect. Keying the reflect button on
   * `recording` alone left a window where it rendered enabled and silently swallowed
   * taps, which is the bug this pair of values exists to make unrepresentable.
   */
  takeInFlight: boolean;
  /** Surface the paywall, saying what opened it (the funnel's `paywall_viewed`, GOO-776). */
  showPaywall: (source: PaywallSource) => void;
  /**
   * The prompt the LIVE take is answering, captured when it started.
   *
   * Undefined for a free take, which answers none — so this doubles as the free-take
   * signal. Snapshotted rather than read live because the card's prompt pool is not
   * stable during a take: usePromptSync refreshes server prompts and GOO-318 retires
   * them, so a live read can drift onto a different prompt mid-recording (GOO-370).
   */
  activePromptText: string | undefined;
  /**
   * The key of the prompt card the take in flight answers (see BeginRecordOptions.promptKey),
   * whichever screen started it. Null when no take is in flight, and for a take that answers no
   * card. Set only when a start is dispatched, so a blocked start never names a prompt; a
   * dispatched start that fails never flips `recording`, which is how a screen tells a take
   * that really started from one that only opened.
   */
  activePromptKey: string | null;
  /** Keep global completion UI behind the live mic and recording-owned modals. */
  handoffBlocked: boolean;
  /**
   * Per prompt card key, whether the last take stopped for it was saved (see takeOutcomes).
   * Absent until that take's save settles, and forgotten when a new start for the key is
   * dispatched. The prompt screen reads this rather than the app-wide `error`, which any later
   * start clears and a superseded or auto-stopped take never shows (GOO-731).
   */
  takeOutcomes: TakeOutcomes;
  /**
   * Takes a record tap a screen leaves unanswered as it unmounts, with the words that screen
   * already spoke for it, and answers it here, by the screens' rules
   * (useOrphanedStartAnnouncement). useBlockedStartAnnouncement calls it: Back from the prompt
   * screen while its start is still opening the mic would otherwise leave that start's outcome
   * spoken by nobody (GOO-732).
   */
  handOffRecordTap: (outcome: RecordTapOutcome, said: string | null) => void;
}

const RecordingContext = createContext<RecordingContextValue | null>(null);

/** Access the single app-wide recording flow. Must be inside RecordingProvider. */
export function useRecording(): RecordingContextValue {
  const ctx = useContext(RecordingContext);
  if (!ctx) throw new Error('useRecording must be used within a RecordingProvider');
  return ctx;
}

/**
 * Owns the single `useRecordingFlow` (the background-transcription callbacks are
 * registered once at module level, so there must be exactly one instance), the
 * trial gate + start guard, the paywall, and the reflect-record modal. The home tab's
 * prompt cards and Speak freely button, the prompt screen, and the reflect modal all drive
 * this one flow.
 */
export function RecordingProvider({ children }: { children: ReactNode }) {
  const addEntry = useJournalStore((s) => s.addEntry);
  const storeSubmitAudioEntry = useJournalStore((s) => s.submitAudioEntry);
  const storeAddPendingTranscription = useJournalStore((s) => s.addPendingTranscription);
  const failPendingTranscription = useJournalStore((s) => s.failPendingTranscription);
  const markOfflineTranscription = useJournalStore((s) => s.markOfflineTranscription);
  const resolvePendingTranscription = useJournalStore((s) => s.resolvePendingTranscription);
  const reloadEntries = useJournalStore((s) => s.loadAll);
  const uid = useJournalStore((s) => s.uid);
  const trialEntriesUsed = useJournalStore((s) => s.trialEntriesUsed);
  const subscriptionStatus = useJournalStore((s) => s.subscriptionStatus);
  const { isPro, isReady: rcReady, error: rcError, productsUnavailable, refreshEntitlement } = useRevenueCat();

  // Queued takes are owned by the session that recorded them, and the startup sweep runs
  // on mount BEFORE auth resolves a uid — so the session-dependent half of startup (adopt
  // legacy jobs, replay pending cards, drain) has to wait for one. Re-running on every uid
  // change is also what lets a take parked under another account resume when that account
  // signs back in. Idempotent: enqueue is keyed by jobId, the card upserts, the drain is
  // single-flight.
  useEffect(() => {
    if (!uid) return;
    // Optimistic pending cards are not uid-scoped. Without clearing on rotation, a
    // sign-out → fresh anon session (or account switch) would keep the prior user's
    // failed/transcribing cards on screen even though the worker correctly refuses to
    // drain foreign jobs — and Retry would strand the card in 'transcribing' forever.
    useJournalStore.getState().clearPendingTranscriptions();
    // A cloud-consent grant no account holds yet goes to this one (GOO-654): the device-wide grant
    // of the build before per-account consent, claimed by the account signed in at the first
    // launch after the update, or one given before any session existed. Once, and a no-op after.
    // Not awaited: a take the resume below parks for want of it drains when the bind lands.
    void bindUnboundCloudConsent(uid);
    // GOO-893: reconcile this account's grant with the server consent ledger (a reinstall or a new
    // device restores a live grant for the current disclosure; one revoked elsewhere stops counting
    // here), then send any grant the ledger has not acknowledged. Never awaited: recording and the
    // drain do not wait on the ledger, and a take a restore unparks drains when the write lands.
    void syncConsentLedger(uid);
    void resumeTranscriptionForSession();
  }, [uid]);

  // No account, no analytics consent (GOO-776), and no account for the ledger's foreground watch
  // to read again: the next account's ledger decides afresh.
  useEffect(() => {
    if (!uid) void syncConsentLedger(null);
  }, [uid]);

  const [paywallVisible, setPaywallVisible] = useState(false);
  const [paywallSource, setPaywallSource] = useState<PaywallSource>('trial_gate');
  const openPaywall = useCallback((source: PaywallSource) => {
    setPaywallSource(source);
    setPaywallVisible(true);
  }, []);
  const [reflectSubject, setReflectSubject] = useState<ReflectSubject | null>(null);
  const [consentVisible, setConsentVisible] = useState(false);
  const [hapticOnly, setHapticOnly] = useState(false);
  // Non-null means this modal is for saved audio, never a request to start the mic.
  const queuedConsentUidRef = useRef<string | null>(null);
  const reviewCloudConsent = useCallback(() => {
    const owner = useJournalStore.getState().uid;
    if (!owner) return;
    queuedConsentUidRef.current = owner;
    setConsentVisible(true);
  }, []);
  // Why the last consent decline did not stick, shown on the record surface once the modal has
  // closed. Cleared by the next record attempt, which asks again.
  const [consentSaveError, setConsentSaveError] = useState<string | null>(null);
  // Held while a decline's write is in flight; see declineCloudConsent.
  const decliningRef = useRef(false);
  const startPendingRef = useRef(false);
  // Render-visible mirror of startPendingRef. The ref exists because the single-start
  // guard has to be readable SYNCHRONOUSLY inside beginRecord — a state read there would
  // still hold the pre-dispatch value and let a double-tap through. But a ref does not
  // re-render, so anything that has to LOOK different while a start is in flight (the
  // reflect control) cannot see it. Both are written through setStartPending below.
  const [startPending, setStartPendingState] = useState(false);
  const setStartPending = useCallback((v: boolean) => {
    startPendingRef.current = v;
    setStartPendingState(v);
  }, []);
  // The take (promptId + begin options) held while the cloud-consent modal is open, so
  // the consent handlers can start it exactly as a normal dispatch would (incl. promptKey).
  const pendingPromptIdRef = useRef<string | null>(null);
  const pendingOptsRef = useRef<BeginRecordOptions | null>(null);
  // The prompt the in-flight take answers, held for the life of the take so the sheet can
  // echo it. State, not a ref: the sheet has to re-render when it is set.
  const [activePromptText, setActivePromptText] = useState<string | undefined>(undefined);
  // The server prompt the in-flight take answers (null for a free take or a local prompt),
  // retired when the take stops so no surface offers it again (GOO-318). Written only where
  // a start is dispatched, so a blocked start never consumes the prompt it was offered.
  // Lives here, not on the screen that started the take, because the take outlives that
  // screen (GOO-719). A ref: nothing renders from it.
  const activePromptIdRef = useRef<string | null>(null);
  // What the dispatched take answers, for the funnel's first session (GOO-776): read when the
  // take starts recording, cleared when it stops. Null for a take this mount did not dispatch (one
  // adopted after App Lock), which counts as `journal`.
  const dispatchedSourceRef = useRef<SessionSource | null>(null);
  // The card key of the prompt the take answers, written beside activePromptIdRef. State, not a
  // ref: the prompt screen renders from it. Published only while a take is in flight (below), so
  // the value a take leaves behind is never read.
  const [activePromptKey, setActivePromptKey] = useState<string | null>(null);
  // See RecordingContextValue.takeOutcomes. Written by each take's own save outcome, which
  // recording.ts reports under the key that take was started with, never read off the live
  // activePromptKey: a newer start can replace that before an older take's save settles.
  const [takeOutcomes, setTakeOutcomes] = useState<TakeOutcomes>({});
  // Stopped takes whose save failed, each one for useFailedSaveAnnouncement to answer (GOO-732).
  // A count, not takeOutcomes: that ignores a free take (key null), and a second failure under the
  // same key leaves it unchanged.
  const [failedSaves, setFailedSaves] = useState(0);
  const onTakeSettled = useCallback((key: string | null, saved: boolean) => {
    setTakeOutcomes((o) => settleTakeOutcome(o, key, saved));
    if (!saved) setFailedSaves((n) => n + 1);
  }, []);
  const clearTakeOutcomes = useCallback(() => setTakeOutcomes({}), []);
  useResetOnAccountChange(uid, clearTakeOutcomes);
  // The previous `recording`, so only a real stop (true → false) retires the prompt.
  const wasRecordingRef = useRef(false);
  const retireServerPrompt = useJournalStore((s) => s.retireServerPrompt);
  // A queued take retires the prompt it answered as well. This is the durable path, beside the
  // immediate one in the effect below, which needs this provider mounted to see the stop. It is
  // not always mounted: with App Lock on, AppLockGate unmounts it as soon as the app leaves the
  // foreground, and leaving the foreground is exactly what auto-stops a take. A take auto-stopped
  // during startup never flips `recording` at all. recording.ts calls this through onPending, at
  // module level and via the flow's latest wiring, once the take is persisted, so it runs in both
  // cases. A blocked or failed start is never queued, so it still consumes nothing. Replays of the
  // card (Retry, relaunch, a consent resume) retire again, which is harmless: it is a local filter.
  const addPendingTranscription = useCallback(
    (pending: PendingTranscription) => {
      storeAddPendingTranscription(pending);
      if (pending.promptId) retireServerPrompt(pending.promptId);
    },
    [storeAddPendingTranscription, retireServerPrompt],
  );

  const subscribed = isPro || subscriptionStatus === 'active' || subscriptionStatus === 'inGracePeriod';

  // What a save does with the server's trial refusal (GOO-764). The entitlement is read through
  // refs at each refusal: the drain calls a save long after the render that wired it, and a
  // purchase can land while a take waits. At the first refusal RevenueCat is asked afresh, since
  // isPro is its cached answer; the refresh updates isPro, which the later refusals read. With the
  // entitlement, the take waits for the webhook to reach the server and is admitted again; without
  // it, the paywall opens. See purchaseSyncAdmission.ts.
  const isProRef = useRef(isPro);
  isProRef.current = isPro;
  const refreshEntitlementRef = useRef(refreshEntitlement);
  refreshEntitlementRef.current = refreshEntitlement;
  const purchaseSync = useMemo<PurchaseSyncDeps>(
    () => ({
      isEntitled: () => isProRef.current,
      refreshEntitlement: () => refreshEntitlementRef.current(),
      openPaywall: () => openPaywall('trial_gate'),
    }),
    [openPaywall],
  );

  // Backstop: if the client trial pre-check was stale and submit_entry rejects
  // with the server trial gate, show the paywall, unless the device already holds the
  // entitlement (purchaseSync above). A take still refused is re-thrown so the background
  // worker routes it to a 'failed' card (the WAV + queue meta are retained).
  // The drain calls both saves while its worker holds the take, so the worker's signal for this
  // job is the take's discard signal: a Discard ends the wait at once, and the take is not
  // admitted again (workerJobSignal, PurchaseSyncCancelledError).
  const saveEntry = useCallback(
    async (
      transcript: string,
      audioDuration: number,
      promptId: string | null,
      jobId: string,
      clientKey: string,
      subject: ReflectSubjectRef | null,
      ownerUid: string | null,
      addressee: UnsentLetterAddressee | null,
    ) =>
      admitWhilePurchaseSyncs(
        () =>
          addEntry(transcript, audioDuration, promptId, {
            onEntrySubmitted: (entryId) => {
              markJobSubmitted(jobId, entryId);
              void trackFirstSessionCompleted();
            },
            clientKey,
            subject,
            addressee,
            // The account that recorded the take, so the server refuses the save if the
            // session has since moved to a different one (GOO-557).
            expectedUid: ownerUid,
          }),
        purchaseSync,
        workerJobSignal(jobId),
      ),
    [addEntry, purchaseSync],
  );

  // Long cloud takes route through submit_audio_entry instead of submit_entry,
  // but it's gated by the same trial/quota check server-side — same paywall
  // backstop, and the same wait for a purchase, as saveEntry above. The upload stays
  // in Storage while the take waits: the retry admits the same object. A take still
  // refused after the waits frees it (audioCleanupPolicy.ts), and Retry uploads afresh;
  // so does a take discarded in the wait, since the discard never deletes the object.
  const submitAudioEntry = useCallback(
    async (
      storagePath: string,
      audioDuration: number,
      promptId: string | null,
      jobId: string,
      subject: ReflectSubjectRef | null,
      ownerUid: string | null,
      addressee: UnsentLetterAddressee | null,
    ) =>
      admitWhilePurchaseSyncs(
        () =>
          storeSubmitAudioEntry(storagePath, audioDuration, promptId, {
            onEntrySubmitted: (entryId) => {
              markJobSubmitted(jobId, entryId);
              void trackFirstSessionCompleted();
            },
            subject,
            addressee,
            expectedUid: ownerUid,
          }),
        purchaseSync,
        workerJobSignal(jobId),
      ),
    [storeSubmitAudioEntry, purchaseSync],
  );

  const { isRecording: recording, duration, partialTranscript, error, hint, handleMic, clearStatus, stop, audioLevel, adoptedStartPending } =
    useRecordingFlow({
      saveEntry,
      submitAudioEntry,
      addPendingTranscription,
      failPendingTranscription,
      markOfflineTranscription,
      resolvePendingTranscription,
      reloadEntries,
      // getState(), not a subscribed selector: read when a job is stamped or drained,
      // which can happen long after the render that wired it.
      currentUid: () => useJournalStore.getState().uid,
      onTakeSettled,
    });
  // A start is in flight from its dispatch here (startPending) until it records, and a take while
  // it records. A start a previous mount dispatched, adopted while still opening the mic after App
  // Lock remounted this provider, is one too, though startPending starts false here: every guard
  // and control that reads this refuses it, and the failed-save rule leaves an older take's failure
  // to its answer (GOO-732).
  const takeInFlight = recording || startPending || adoptedStartPending;

  // The on-device voice model warms here (non-blocking) and gates recording. Until it
  // reports ready, a mic tap surfaces a preparing/retry line instead of starting a
  // doomed take — the non-blocking replacement for the old full-screen download wall
  // that could dead-end App Review (Guideline 2.1).
  // The cloud engine needs no on-device model; only prepare whisper when it is the
  // effective engine. Cloud flag OFF ⇒ always whisper ⇒ unchanged behavior.
  const cloudEngine = activeTranscriberId() === 'cloudAssemblyAI';
  const { state: whisperPrep, retry: retryModel } = useWhisperModelPreparation(!cloudEngine);
  // Force a re-render after a local transcription-choice change (the choice lives in a
  // module cache, not React state), so `cloudEngine` + the whisper-prep hook above re-sync
  // to the new engine — e.g. after a consent decline switches cloud → on-device.
  const [, bumpChoice] = useReducer((n: number) => n + 1, 0);
  const model = recordModelStatus(whisperPrep);

  // Only surface the model's preparing/retry line AFTER the user taps record while it
  // isn't ready — otherwise the idle journal footer would show a passive
  // "getting ready…" on every cold launch before any interaction. Cleared once ready.
  const [recordBlockedByModel, setRecordBlockedByModel] = useState(false);
  useEffect(() => {
    if (model.ready) setRecordBlockedByModel(false);
  }, [model.ready]);

  // Drop the echoed prompt when the take ends. Deliberately keyed on `recording` ALONE,
  // handleMic resets `error` as part of starting, so an effect
  // that also watched `error` could fire while a start is still in flight — recording not
  // yet true — and clear the prompt the dispatch just set.
  useEffect(() => {
    if (!recording) setActivePromptText(undefined);
  }, [recording]);

  // Retire the answered prompt the moment its take stops (GOO-318), without waiting for the WAV
  // to be persisted and queued. Only while this provider is mounted; addPendingTranscription
  // above covers the stops it never sees. Keyed on `recording` alone: a failed start never flips
  // it true, so it cannot retire anything, and the next dispatch overwrites the id it left behind.
  useEffect(() => {
    // The first take of the install starting to record is the funnel's first session (GOO-776).
    if (recording && !wasRecordingRef.current) {
      const history = journalHistory(useJournalStore.getState());
      void trackFirstSessionStarted(dispatchedSourceRef.current ?? 'journal', history);
    }
    const id = promptToRetire({ wasRecording: wasRecordingRef.current, promptId: activePromptIdRef.current }, recording);
    if (id) retireServerPrompt(id);
    if (!recording && wasRecordingRef.current) {
      activePromptIdRef.current = null;
      dispatchedSourceRef.current = null;
    }
    wasRecordingRef.current = recording;
  }, [recording, retireServerPrompt]);

  useEffect(() => {
    if (!recording && !startPending) setHapticOnly(false);
  }, [recording, startPending]);

  // A normal tap and a consent-held tap both dispatch the same take. Keeping the mutable
  // prompt state beside that one dispatch prevents one path from saving a differently-attributed
  // take or leaving the previous card's outcome visible.
  const dispatchStart = useCallback(
    (promptId: string | null, opts?: BeginRecordOptions | null) => {
      setStartPending(true);
      setHapticOnly(opts?.hapticOnly ?? isEyesClosedRecordingEnabled());
      // Always assign, never conditionally: a free take must CLEAR the prompt a previous
      // prompted take left behind, or the sheet would echo a prompt this take is not
      // answering, and its stop would retire a prompt it never answered.
      activePromptIdRef.current = promptId;
      dispatchedSourceRef.current = sessionSourceFor({
        promptId,
        promptKey: opts?.promptKey ?? null,
        subjectKind: opts?.subject?.kind ?? null,
      });
      setActivePromptText(opts?.promptText);
      setActivePromptKey(opts?.promptKey ?? null);
      // Here, where the start is dispatched, never beside clearStatus above: a tap the gates
      // refuse must leave the last take's failed save standing (GOO-731).
      setTakeOutcomes((o) => forgetTakeOutcome(o, opts?.promptKey ?? null));
      opts?.onStart?.();
      // Release after native startup settles, even if it never became recording.
      void handleMic(promptId, opts?.subject ?? null, opts?.promptKey ?? null, opts?.addressee ?? null)
        .finally(() => setStartPending(false));
    },
    [handleMic, setStartPending],
  );

  const beginRecord = useCallback(
    (promptId: string | null, opts?: BeginRecordOptions): boolean => {
      if (recording) {
        void handleMic(null); // stop toggle
        return false;
      }
      if (startPendingRef.current) return false; // a start is already in flight
      // A start a previous mount dispatched can still be in flight after App Lock remounts this
      // provider (startPending starts false here). Claiming the prompt refs for this tap would
      // echo — and on stop retire — a prompt that take never answered (GOO-729).
      if (isRecordingActive()) return false;
      // A new attempt starts from no status; it gets its own outcome. The hint or error the last
      // take or start left (an auto-stop, the time-limit warning, a failed save) and the line a
      // failed consent decline left are not this attempt's. Kept, they would be drawn under the
      // control just tapped, and would hide the voice model's status behind them. The paywall
      // and the consent sheet raise no status, so after them nothing shows (PR #554).
      clearStatus();
      setConsentSaveError(null);

      // The cloud engine records without a local model; only the on-device engine
      // needs whisper ready before starting a take.
      const cloud = activeTranscriberId() === 'cloudAssemblyAI';
      if (!cloud && !model.ready) {
        // Voice model still preparing (or failed): don't start a doomed take. The tap is
        // the interaction that makes the status relevant, so surface it now; on a failed
        // prep, retry the download. The rest of the app stays usable.
        setRecordBlockedByModel(true);
        if (model.error) retryModel();
        opts?.onRefused?.('model');
        return false;
      }

      // Trial gate BEFORE the consent gate: a trial-blocked user must hit the paywall,
      // never the consent modal (else they could start a take from the modal handlers
      // without ever passing the trial check). The gate fails OPEN while RC is
      // unsettled OR the catalog never loaded (GOO-484): a paywall with nothing to
      // sell is a hard lock, and the server's trial_exhausted backstop still enforces
      // the limit — a rejected take lands on a failed card with its WAV retained.
      if (
        shouldBlockRecordingForTrial({
          rcReady,
          rcError,
          productsUnavailable,
          trialEntriesUsed,
          subscribed,
        })
      ) {
        openPaywall('trial_gate');
        opts?.onRefused?.('paywall');
        return false;
      }

      // Just-in-time consent safety net: a cloud upload with no recorded consent
      // (residual case — onboarding/Settings are the primary consent surfaces). Hold the
      // take (promptId + opts) until the user answers the modal; the consent handlers
      // start it, recording its prompt just like a normal dispatch.
      if (
        cloud &&
        shouldPromptCloudConsent({
          engine: 'cloudAssemblyAI',
          // The signed-in account's own grant (GOO-654): another account's consent on this
          // device does not cover this one, which sees the disclosure and answers for itself.
          consentGrantedAt: cloudConsentGrantedAtFor(
            cachedTranscriptionPreference(),
            useJournalStore.getState().uid,
          ),
        })
      ) {
        queuedConsentUidRef.current = null;
        pendingPromptIdRef.current = promptId;
        pendingOptsRef.current = opts ?? null;
        setConsentVisible(true);
        opts?.onRefused?.('consent');
        return false;
      }
      dispatchStart(promptId, opts);
      return true;
    },
    [recording, rcReady, rcError, productsUnavailable, trialEntriesUsed, subscribed, clearStatus, model.ready, model.error, retryModel, dispatchStart, openPaywall],
  );

  // Only one take at a time: don't open the reflect modal over an in-flight
  // recording — nor during the "start pending" window after a journal start is
  // dispatched but `recording` hasn't flipped true yet, nor over a start adopted after
  // App Lock's remount — else it would show that take's live state as if it were the
  // subject's, claim the take as its own once it records, and on Android its error row
  // would read that start's failure a second time. The ref catches a start dispatched
  // earlier in the same handler, before takeInFlight re-renders.
  const openReflectRecord = useCallback(
    (subject: ReflectSubject) => {
      if (!takeInFlight && !startPendingRef.current) setReflectSubject(subject);
    },
    [takeInFlight],
  );
  const showPaywall = openPaywall;

  // Resolve the consent modal by starting the held take. Accept stamps consent and
  // records via cloud; decline switches to on-device and records with whisper (the
  // background worker downloads the model on demand if it isn't present yet).
  const handleConsentAccept = useCallback(() => {
    // A decline still being written owns the modal: its choice is already in the cache, so a
    // take started here would be drained on-device under a consent the user just gave.
    if (decliningRef.current) return;
    setConsentVisible(false);
    if (queuedConsentUidRef.current !== null) {
      const owner = queuedConsentUidRef.current;
      if (owner !== useJournalStore.getState().uid) return;
      void saveCloudConsent(owner, Date.now(), 'app_queued_prompt').then((saved) => {
        if (!saved) Alert.alert('Couldn’t save your OK', 'Your recording is still waiting. Please try again.');
      });
      return;
    }
    // Not awaited: the user consented to this take here, and the take goes ahead either way. A
    // write that fails only rolls the stamp back, so the next cloud take asks again.
    // For the account signed in now, which is the one that saw the disclosure (GOO-654).
    void saveCloudConsent(useJournalStore.getState().uid, Date.now(), 'app_record_prompt');
    const promptId = pendingPromptIdRef.current;
    const opts = pendingOptsRef.current;
    pendingPromptIdRef.current = null;
    pendingOptsRef.current = null;
    dispatchStart(promptId, opts);
  }, [dispatchStart]);

  const handleConsentDecline = useCallback(() => {
    if (queuedConsentUidRef.current !== null) {
      setConsentVisible(false);
      return; // Keep the saved take parked; declining never deletes its audio.
    }
    // v1 (GOO-574): with on-device not selectable there is no second engine to fall back to.
    // Writing the on-device choice anyway would store a preference the resolver ignores, leave
    // consent unstamped, and re-open this modal on the next record tap — a loop with no exit.
    // So decline means "not this take": drop the held take and record nothing. The next tap
    // asks again, which is what the failed-write path already does.
    if (!ON_DEVICE_TRANSCRIPTION_SELECTABLE) {
      setConsentVisible(false);
      pendingPromptIdRef.current = null;
      pendingOptsRef.current = null;
      setStartPending(false);
      setConsentSaveError(null);
      return;
    }
    // Decline → transcribe on-device from now on. The whisper model may still need to
    // download, so don't start a take with no feedback: clear the held take, free the
    // start guard, surface the existing "getting ready" hint, and force a re-render so the
    // model-prep hook re-enables for the now-effective whisper engine. The user records
    // once it's ready.
    //
    // The modal stays up, and Accept is ignored, until the choice is written; once it settles
    // the modal closes and the held take is dropped either way (see declineCloudConsent). A
    // failure is said on the record surface, and the next record tap asks again.
    void declineCloudConsent(decliningRef, {
      save: () => saveTranscriptionChoice('onDevice'),
      settle: (saveError) => {
        setConsentVisible(false);
        pendingPromptIdRef.current = null;
        pendingOptsRef.current = null;
        setStartPending(false);
        setConsentSaveError(saveError);
        // Nothing was stored, so the engine is still cloud: no model to prepare, no re-render.
        if (saveError) return;
        setRecordBlockedByModel(true);
        bumpChoice();
      },
    });
  }, [setStartPending]);

  // Surface the model's preparing/retry line through the same hint/error channel the
  // record surfaces already render — but ONLY once the user has tapped record while it
  // wasn't ready, so the idle footer stays quiet on launch. Live recording-flow
  // messages always take precedence.
  const showModelStatus = recordBlockedByModel && !model.ready;
  const mergedError = error ?? consentSaveError ?? (showModelStatus ? model.error : null);
  const mergedHint = hint ?? (showModelStatus ? model.hint : null);

  // The flow's own `error`, never mergedError: the model status and the consent line are never a
  // save's error. One provider speaks, so home and the prompt screen do not each say it.
  useFailedSaveAnnouncement(failedSaves, { error, takeInFlight, reflectModalOpen: reflectSubject !== null });
  // The voice model failing to prepare after a tap was already answered (with "preparing"): the
  // footer shows its error, and no tap is left to speak it (GOO-754). Counted when the error itself
  // appears while shown. A tap on a model that has already failed shows the same error without
  // changing it, and that tap's own announcement speaks it, so it is not counted twice.
  const [modelFailures, setModelFailures] = useState(0);
  const lastModelError = useRef(model.error);
  useEffect(() => {
    const previous = lastModelError.current;
    lastModelError.current = model.error;
    if (showModelStatus && model.error !== null && model.error !== previous) setModelFailures((n) => n + 1);
  }, [model.error, showModelStatus]);
  useFailedSaveAnnouncement(modelFailures, {
    // Only while the footer shows it: a take's own error or the consent line comes first there.
    error: mergedError === model.error ? mergedError : null,
    takeInFlight,
    reflectModalOpen: reflectSubject !== null,
  });
  // A start no screen is left to answer: one whose screen went (it hands its tap here), or one
  // adopted after App Lock. The merged status, which is what the screens read (GOO-732).
  const handOffRecordTap = useOrphanedStartAnnouncement({
    error: mergedError,
    hint: mergedHint,
    recording,
    takeInFlight,
    adoptedStartPending,
  });
  const value = useMemo(
    () => ({
      recording,
      duration,
      partialTranscript,
      error: mergedError,
      hint: mergedHint,
      beginRecord,
      reviewCloudConsent,
      openReflectRecord,
      takeInFlight,
      showPaywall,
      activePromptText,
      activePromptKey: takeInFlight ? activePromptKey : null,
      handoffBlocked:
        takeInFlight || paywallVisible || !!reflectSubject || consentVisible,
      takeOutcomes,
      handOffRecordTap,
    }),
    [recording, duration, partialTranscript, mergedError, mergedHint, beginRecord, reviewCloudConsent, openReflectRecord, takeInFlight, showPaywall, activePromptText, activePromptKey, paywallVisible, reflectSubject, consentVisible, takeOutcomes, handOffRecordTap],
  );

  return (
    <RecordingContext.Provider value={value}>
      {children}
      <Modal
        visible={paywallVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setPaywallVisible(false)}
      >
        <PaywallView source={paywallSource} onDismiss={() => setPaywallVisible(false)} />
      </Modal>
      <RecordModal
        subject={reflectSubject}
        recording={recording}
        opening={startPending && !recording}
        onStop={() => void stop()}
        duration={duration}
        partialTranscript={partialTranscript}
        error={mergedError}
        hint={mergedHint}
        beginRecord={beginRecord}
        onClose={() => setReflectSubject(null)}
      />
      {/* Global recording surface. Docked above the tab bar so a live take stays
          visible and stoppable from EVERY tab — the recorder is module-level and
          survives navigation, so before this it could run with no indicator and no
          stop control once you left the journal. Gated on the reflect modal — whatever
          it is reflecting on — which renders its own recording UI for that flow. */}
      {shouldShowRecordingSheet({ recording, opening: startPending, reflectModalOpen: !!reflectSubject }) ? (
        <RecordingSheet
          opening={startPending && !recording}
          minimal={hapticOnly}
          audioLevel={audioLevel}
          durationLabel={formatRecordingDuration(duration)}
          promptText={activePromptText}
          onStop={() => void stop()}
        />
      ) : null}
      <TranscriptionConsentModal
        visible={consentVisible}
        onAccept={handleConsentAccept}
        onDecline={handleConsentDecline}
      />
    </RecordingContext.Provider>
  );
}
