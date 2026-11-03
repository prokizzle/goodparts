import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Modal, Platform } from 'react-native';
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
import { useRecordingSheetPresence } from './recordingSheetPresence';
import { useReduceMotionLive } from '../../hooks/useReduceMotionLive';
import { formatRecordingDuration, RECORDING_PAUSED_MESSAGE } from '../../services/recordingFlowMessages';
import { isFeatureOn, subscribeKillSwitches } from '../../services/killSwitches';
import { trialMoment as trialMomentOf, trialReveal, type TrialMoment } from '../../services/trialReveal';
import { currentOpenQuestion, subscribeOpenQuestion } from '../../services/openQuestion';
import type { FSPart } from '../../store/journalStoreTypes';
import { isRecordingActive, markJobSubmitted, workerJobSignal } from '../../services/recording';
import { activeTranscriberId } from '../../services/transcription/registry';
import { bindUnboundCloudConsent } from '../../services/transcriptionPreference';
import { syncConsentLedger } from '../../services/consentLedger';
import { journalHistory, sessionSourceFor } from '../../services/funnelEventProps';
import { trackFirstSessionCompleted, trackFirstSessionStarted } from '../../services/funnelMetrics';
import type { PaywallSource, SessionSource } from '../../services/posthogEvents';
import { promptToRetire } from './promptRetirement';
import { forgetTakeOutcome, settleTakeOutcome, type TakeOutcomes } from './takeOutcomes';
import { useResetOnAccountChange } from '../../hooks/useResetOnAccountChange';
import { useFailedSaveAnnouncement } from '../../hooks/useFailedSaveAnnouncement';
import { useOrphanedStartAnnouncement } from '../../hooks/useOrphanedStartAnnouncement';
import type { RecordTapOutcome } from '../journal/recordStatusAnnouncement';
import { isEyesClosedRecordingEnabled } from '../../services/eyesClosedMode';
import type { ReportedAudioRoute } from '../../services/entryResidency';

const NO_PARTS: readonly FSPart[] = [];

/**
 * The gate that refused a record tap, as BeginRecordOptions.onRefused reports it:
 * - `model`: the on-device voice model is not ready. The provider raises its status (preparing,
 *   or a failed download) in the same render, and that status is the tap's only feedback.
 * - `paywall`: the trial is used up, and the paywall opens. The paywall is its own feedback: it
 *   raises no status.
 * - `paused`: the `recording` kill switch is off (GOO-1019). The provider raises
 *   RECORDING_PAUSED_MESSAGE as its hint in the same render, and that is the tap's feedback.
 *   Only new starts are refused: takes already queued still transcribe and save.
 * Consent never refuses a tap (GOO-918): a take with no collection grant records and is kept on
 * the device, and its pending card offers the collection switch inline.
 */
export type RecordRefusal = 'model' | 'paywall' | 'paused';

interface BeginRecordOptions {
  /** Run when a fresh start is dispatched — gate + single-start guard passed — on the tap (home
   *  and the prompt screen speak a start that then fails). Not run for a stop, a blocked gate, or
   *  an in-flight start. The async native start may still fail afterward. */
  onStart?: () => void;
  /** Run when a gate refuses the tap, with the gate (RecordRefusal), so home and the prompt
   *  screen speak only a status the tap raised (PR #554). Not run for a stop, or for a start
   *  already in flight: that take answers the tap. */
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

/**
 * The live take's clock and partial transcript, which change every second during a take
 * (goodparts-bs5). They have their own context so that a tick re-renders only the screens that
 * show them, not every useRecording() consumer.
 */
interface RecordingTimerValue {
  duration: number;
  partialTranscript: string;
}

interface RecordingContextValue {
  recording: boolean;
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
  /**
   * Where the account stands in the free trial, from the record gate's own inputs (GOO-1151):
   * `one_left`, `exhausted` or `none` (a subscriber, the paywall switch off, an unread count).
   * The trial notices on home and the entry screen read it.
   */
  trialMoment: TrialMoment;
}

const RecordingContext = createContext<RecordingContextValue | null>(null);
const RecordingTimerContext = createContext<RecordingTimerValue | null>(null);

/** The live take's duration and partial transcript. Must be inside RecordingProvider. */
export function useRecordingTimer(): RecordingTimerValue {
  const ctx = useContext(RecordingTimerContext);
  if (!ctx) throw new Error('useRecordingTimer must be used within a RecordingProvider');
  return ctx;
}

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
  const markPausedTranscription = useJournalStore((s) => s.markPausedTranscription);
  const resolvePendingTranscription = useJournalStore((s) => s.resolvePendingTranscription);
  const reloadEntries = useJournalStore((s) => s.loadAll);
  const uid = useJournalStore((s) => s.uid);
  const trialEntriesUsed = useJournalStore((s) => s.trialEntriesUsed);
  const subscriptionStatus = useJournalStore((s) => s.subscriptionStatus);
  const { customerInfo, isPro, isReady: rcReady, error: rcError, productsUnavailable, refreshEntitlement } = useRevenueCat();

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
  // The trial reveal (GOO-1150): only a trial-ending opening reads the parts, and only while the
  // sheet shows, so the provider does not re-render on every parts change.
  const revealShown = paywallVisible && paywallSource === 'trial_gate';
  const revealParts = useJournalStore((s) => (revealShown ? (s.parts ?? NO_PARTS) : NO_PARTS));
  // Home's open question, followed live while that sheet shows: home can publish, change or clear
  // it after the sheet opens. Subscribed only then, like the parts.
  const subscribeRevealQuestion = useCallback(
    (listener: () => void) => (revealShown ? subscribeOpenQuestion(listener) : () => {}),
    [revealShown],
  );
  const revealQuestion = useSyncExternalStore(subscribeRevealQuestion, () =>
    revealShown ? currentOpenQuestion() : null,
  );
  const [reflectSubject, setReflectSubject] = useState<ReflectSubject | null>(null);
  const [hapticOnly, setHapticOnly] = useState(false);
  // Read by the take's 30-minute warning, which fires long after the render that wired it
  // (goodparts-jss, MOT-11): an Eyes-closed take feels the warning it cannot read.
  const hapticOnlyRef = useRef(false);
  hapticOnlyRef.current = hapticOnly;
  const isHapticOnly = useCallback(() => hapticOnlyRef.current, []);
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
      consentMergedFrom?: string,
      audioRoute?: ReportedAudioRoute | null,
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
            // The grant the drain admitted a merged take on covers its save too (GOO-918).
            consentMergedFrom,
            // How the phone transcribed it, reported once the entry exists (GOO-596).
            audioRoute,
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
      markPausedTranscription,
      resolvePendingTranscription,
      reloadEntries,
      // getState(), not a subscribed selector: read when a job is stamped or drained,
      // which can happen long after the render that wired it.
      currentUid: () => useJournalStore.getState().uid,
      onTakeSettled,
      isHapticOnly,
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
  const model = recordModelStatus(whisperPrep);

  // Only surface the model's preparing/retry line AFTER the user taps record while it
  // isn't ready — otherwise the idle journal footer would show a passive
  // "getting ready…" on every cold launch before any interaction. Cleared once ready.
  const [recordBlockedByModel, setRecordBlockedByModel] = useState(false);
  useEffect(() => {
    if (model.ready) setRecordBlockedByModel(false);
  }, [model.ready]);

  // A tap the recording kill switch refused (GOO-1019) shows RECORDING_PAUSED_MESSAGE until the
  // next tap, or until the switch is back on.
  const [recordPaused, setRecordPaused] = useState(false);
  // The paywall switch as state, so the trial notices follow it when it flips (GOO-1151). The
  // record gate keeps reading it at the tap.
  const [paywallOn, setPaywallOn] = useState(() => isFeatureOn('paywall'));
  useEffect(
    () =>
      subscribeKillSwitches((next) => {
        if (next.recording) setRecordPaused(false);
        setPaywallOn(next.paywall);
      }),
    [],
  );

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

  // Every start goes through this one dispatch. Keeping the mutable prompt state beside it
  // prevents a start from saving a differently-attributed take or leaving the previous card's
  // outcome visible.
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
      // take or start left (an auto-stop, the time-limit warning, a failed save) is not this
      // attempt's. Kept, it would be drawn under the control just tapped, and would hide the voice
      // model's status behind it. The paywall raises no status, so after it nothing shows (PR #554).
      clearStatus();
      setRecordPaused(false);

      // The recording kill switch (GOO-1019) refuses new starts only: a take already queued still
      // transcribes and saves. Before the model gate, so a paused app never starts a model download
      // for a take it will not record.
      if (!isFeatureOn('recording')) {
        setRecordBlockedByModel(false);
        setRecordPaused(true);
        opts?.onRefused?.('paused');
        return false;
      }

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

      // The trial gate. It fails OPEN while RC is
      // unsettled OR the catalog never loaded (GOO-484): a paywall with nothing to
      // sell is a hard lock, and the server's trial_exhausted backstop still enforces
      // the limit — a rejected take lands on a failed card with its WAV retained.
      if (
        shouldBlockRecordingForTrial({
          os: Platform.OS,
          rcReady,
          rcError,
          productsUnavailable,
          entitlementKnown: customerInfo !== null,
          trialEntriesUsed,
          subscribed,
          // Read at the tap: the paywall kill switch can flip while the app runs (GOO-1019).
          paywallOn: isFeatureOn('paywall'),
        })
      ) {
        openPaywall('trial_gate');
        opts?.onRefused?.('paywall');
        return false;
      }

      // No consent gate here (GOO-918): recording works without the collection grant. The take is
      // kept on the device, the drain parks it as consent-waiting for every engine, and its
      // pending card offers the collection switch inline. Nothing leaves the phone until then.
      dispatchStart(promptId, opts);
      return true;
    },
    [recording, rcReady, rcError, productsUnavailable, customerInfo, trialEntriesUsed, subscribed, clearStatus, model.ready, model.error, retryModel, dispatchStart, openPaywall],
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

  // Surface the model's preparing/retry line through the same hint/error channel the
  // record surfaces already render — but ONLY once the user has tapped record while it
  // wasn't ready, so the idle footer stays quiet on launch. Live recording-flow
  // messages always take precedence.
  const showModelStatus = recordBlockedByModel && !model.ready;
  const mergedError = error ?? (showModelStatus ? model.error : null);
  // A paused tap (GOO-1019) clears the model status above, so the two never show together.
  const mergedHint = hint ?? (recordPaused ? RECORDING_PAUSED_MESSAGE : showModelStatus ? model.hint : null);

  // The flow's own `error`, never mergedError: the model status is never a save's error. One provider speaks, so home and the prompt screen do not each say it.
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
    // Only while the footer shows it: a take's own error comes first there.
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
  const trialMoment = trialMomentOf({ os: Platform.OS, trialEntriesUsed, subscribed, paywallOn });
  const value = useMemo(
    () => ({
      recording,
      error: mergedError,
      hint: mergedHint,
      beginRecord,
      openReflectRecord,
      takeInFlight,
      showPaywall,
      activePromptText,
      activePromptKey: takeInFlight ? activePromptKey : null,
      handoffBlocked:
        takeInFlight || paywallVisible || !!reflectSubject,
      takeOutcomes,
      handOffRecordTap,
      trialMoment,
    }),
    [recording, mergedError, mergedHint, beginRecord, openReflectRecord, takeInFlight, showPaywall, activePromptText, activePromptKey, paywallVisible, reflectSubject, takeOutcomes, handOffRecordTap, trialMoment],
  );

  const timer = useMemo(() => ({ duration, partialTranscript }), [duration, partialTranscript]);

  // goodparts-jss (MOT-02): on Stop the sheet slides down on a timing curve while the new take
  // enters at the top, instead of vanishing in one frame. While it slides it keeps the look it
  // had when the take ended: Stop resets hapticOnly, and the sheet must not re-lay itself out
  // on its way out. Under Reduce Motion it goes at once.
  const sheetShown = shouldShowRecordingSheet({ recording, opening: startPending, reflectModalOpen: !!reflectSubject });
  const sheet = useRecordingSheetPresence(sheetShown, useReduceMotionLive());
  const liveSheetLook = {
    opening: startPending && !recording,
    minimal: hapticOnly,
    durationLabel: formatRecordingDuration(duration),
    promptText: activePromptText,
  };
  const lastSheetLook = useRef(liveSheetLook);
  if (sheetShown) lastSheetLook.current = liveSheetLook;
  const sheetLook = sheetShown ? liveSheetLook : lastSheetLook.current;

  return (
    <RecordingContext.Provider value={value}>
      <RecordingTimerContext.Provider value={timer}>{children}</RecordingTimerContext.Provider>
      <Modal
        visible={paywallVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setPaywallVisible(false)}
      >
        <PaywallView
          source={paywallSource}
          reveal={
            revealShown
              ? trialReveal({
                  parts: revealParts,
                  openQuestion: revealQuestion,
                  // Edges are fetched per screen and held nowhere, and the reveal makes no network call.
                  hasVisibleSystemEdge: false,
                  os: Platform.OS,
                  trialEntriesUsed,
                  subscribed,
                  paywallOn,
                })
              : null
          }
          onDismiss={() => setPaywallVisible(false)}
        />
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
      {sheet.presence !== 'hidden' ? (
        <RecordingSheet
          // A take started while the last sheet slides away gets a sheet of its own.
          key={sheet.generation}
          {...sheetLook}
          audioLevel={audioLevel}
          closing={sheet.presence === 'closing'}
          onClosed={sheet.onClosed}
          onStop={() => void stop()}
        />
      ) : null}
    </RecordingContext.Provider>
  );
}
