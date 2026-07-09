import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Modal } from 'react-native';
import { useRecordingFlow } from '../../hooks/useRecordingFlow';
import { useJournalStore } from '../../store/journalStore';
import { useRevenueCat } from '../../revenuecat/provider';
import { PaywallView } from '../PaywallView';
import { isTrialBlocked, isTrialExhaustedError } from '../../data/trial';
import type { Insight } from '../../data/model';
import { RecordModal } from './RecordModal';

interface BeginRecordOptions {
  /** Run when a fresh start is dispatched — gate + single-start guard passed (e.g.
   *  scroll the record card up). Not run for a stop, a blocked gate, or an in-flight
   *  start. The async native start may still fail afterward. */
  onStart?: () => void;
}

interface RecordingContextValue {
  recording: boolean;
  duration: number;
  partialTranscript: string;
  error: string | null;
  hint: string | null;
  /** Toggle the mic (start when idle / stop when recording), behind the trial gate
   *  and the single-start guard. `promptId` attributes the take on save. Returns
   *  true when a fresh start was DISPATCHED (passed the gate + single-start guard);
   *  the async native start may still fail. Returns false for a stop, a blocked
   *  gate, or a start already in flight — callers key per-take state off that. */
  beginRecord: (promptId: string | null, opts?: BeginRecordOptions) => boolean;
  /** Open the insight-record modal, contextualized by an insight (GOO-317). */
  openInsightRecord: (insight: Insight) => void;
  /** Surface the paywall (e.g. from the Pro entry points). */
  showPaywall: () => void;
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
 * trial gate + start guard, the paywall, and the insight-record modal. Both the
 * journal record card and the insight modal drive this one flow.
 */
export function RecordingProvider({ children }: { children: ReactNode }) {
  const addEntry = useJournalStore((s) => s.addEntry);
  const addPendingTranscription = useJournalStore((s) => s.addPendingTranscription);
  const failPendingTranscription = useJournalStore((s) => s.failPendingTranscription);
  const resolvePendingTranscription = useJournalStore((s) => s.resolvePendingTranscription);
  const trialEntriesUsed = useJournalStore((s) => s.trialEntriesUsed);
  const subscriptionStatus = useJournalStore((s) => s.subscriptionStatus);
  const { isPro, isReady: rcReady, error: rcError } = useRevenueCat();

  const [paywallVisible, setPaywallVisible] = useState(false);
  const [insightRecord, setInsightRecord] = useState<Insight | null>(null);
  const startPendingRef = useRef(false);

  const subscribed = isPro || subscriptionStatus === 'active' || subscriptionStatus === 'inGracePeriod';
  const rcSettled = rcReady && !rcError;

  // Backstop: if the client trial pre-check was stale and submit_entry rejects
  // with the server trial gate, show the paywall. Re-throw so the background
  // worker routes the take to a 'failed' card (the WAV + queue meta are retained).
  const saveEntry = useCallback(
    async (transcript: string, audioDuration: number, promptId: string | null) => {
      try {
        await addEntry(transcript, audioDuration, promptId);
      } catch (e) {
        if (isTrialExhaustedError(e)) setPaywallVisible(true);
        throw e;
      }
    },
    [addEntry],
  );

  const { isRecording: recording, duration, partialTranscript, error, hint, handleMic } =
    useRecordingFlow({ saveEntry, addPendingTranscription, failPendingTranscription, resolvePendingTranscription });

  // Release the single-start guard once capture stops. Keyed on `error` too so a
  // FAILED start (recording never flips true, but error changes) still clears the
  // guard — otherwise a permission denial would lock out further recording.
  useEffect(() => {
    if (!recording) startPendingRef.current = false;
  }, [recording, error]);

  const beginRecord = useCallback(
    (promptId: string | null, opts?: BeginRecordOptions): boolean => {
      if (recording) {
        void handleMic(null); // stop toggle
        return false;
      }
      if (startPendingRef.current) return false; // a start is already in flight
      if (rcSettled && isTrialBlocked(trialEntriesUsed, subscribed)) {
        setPaywallVisible(true);
        return false;
      }
      startPendingRef.current = true;
      opts?.onStart?.();
      void handleMic(promptId);
      return true;
    },
    [recording, rcSettled, trialEntriesUsed, subscribed, handleMic],
  );

  // Only one take at a time: don't open the insight modal over an in-flight
  // recording — nor during the "start pending" window after a journal start is
  // dispatched but `recording` hasn't flipped true yet — else it would show that
  // take's live state as if it were the insight's.
  const openInsightRecord = useCallback(
    (insight: Insight) => {
      if (!recording && !startPendingRef.current) setInsightRecord(insight);
    },
    [recording],
  );
  const showPaywall = useCallback(() => setPaywallVisible(true), []);

  const value = useMemo(
    () => ({ recording, duration, partialTranscript, error, hint, beginRecord, openInsightRecord, showPaywall }),
    [recording, duration, partialTranscript, error, hint, beginRecord, openInsightRecord, showPaywall],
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
        <PaywallView onDismiss={() => setPaywallVisible(false)} />
      </Modal>
      <RecordModal
        insight={insightRecord}
        recording={recording}
        duration={duration}
        partialTranscript={partialTranscript}
        error={error}
        hint={hint}
        beginRecord={beginRecord}
        onClose={() => setInsightRecord(null)}
      />
    </RecordingContext.Provider>
  );
}
