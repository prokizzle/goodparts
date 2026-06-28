// Why this hook is excluded from coverage (see `package.json`
// `collectCoverageFrom` list): it composes `useState` + native-touching
// services (`startRecording`/`stopRecording`) + AppState side effects.
// Testing it would require @testing-library/react-native, which we
// removed intentionally (see PR #1 history). Every branch decision the
// hook makes is delegated to pure helpers that ARE covered:
// `messageForAutoStop`, `formatApproachingLimitMessage`,
// `emptyFlowMessage`, `normalizeRecordingError`, and
// `extractTranscription`. The hook itself is thin glue.
import { useCallback, useRef, useState } from 'react';

import { startRecording, stopRecording, type RecordingState, type RecordingResult } from '../services/recording';
import {
  emptyFlowMessage,
  formatApproachingLimitMessage,
  messageForAutoStop,
} from '../services/recordingFlowMessages';
import { normalizeRecordingError } from '../services/recordingUtils';

interface UseRecordingFlowOptions {
  /** Persist a finished recording. Throws on failure so the hook can surface a message. */
  saveEntry: (transcription: string, duration: number) => Promise<unknown>;
}

interface RecordingFlow {
  isRecording: boolean;
  isTranscribing: boolean;
  duration: number;
  /** Live transcript text, growing as slices transcribe during recording. */
  partialTranscript: string;
  hint: string | null;
  error: string | null;
  handleMic: () => Promise<void>;
}

/**
 * React hook around `services/recording`. Owns the UI-facing state for
 * the record-button + transcript flow and routes events from the
 * service (manual stop, max-duration cap, app backgrounding) into the
 * right hint vs error slot.
 */
export function useRecordingFlow({ saveEntry }: UseRecordingFlowOptions): RecordingFlow {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [duration, setDuration] = useState(0);
  const [partialTranscript, setPartialTranscript] = useState('');
  const [hint, setHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const applyState = useCallback((s: Partial<RecordingState>) => {
    if (s.isRecording !== undefined) setIsRecording(s.isRecording);
    if (s.isTranscribing !== undefined) setIsTranscribing(s.isTranscribing);
    if (s.duration !== undefined) setDuration(s.duration);
    if (s.partialTranscript !== undefined) setPartialTranscript(s.partialTranscript);
    if (s.error !== undefined) setError(s.error);
  }, []);

  const persistResult = useCallback(
    async (
      result: RecordingResult | null,
      fallback: { hint?: string | null; error?: string | null }
    ) => {
      if (result) {
        try {
          await saveEntry(result.transcription, result.duration);
          // Successful save — clear any in-flight error from the
          // recording phase (e.g. auto-stop transitional messages) and
          // surface the optional success hint. Always clear the prior
          // hint too, so an approaching-limit warning doesn't linger
          // after a successful stop.
          setError(null);
          setHint(fallback.hint ?? null);
        } catch (e: unknown) {
          setHint(null);
          setError(normalizeRecordingError(e, 'Failed to save entry'));
        }
      } else if (fallback.error !== undefined) {
        setHint(null);
        setError(fallback.error);
      }
    },
    [saveEntry]
  );

  // Tracks whether an auto-stop's onAutoStop callback fired between
  // when handleMic awaited stopRecording and when stopRecording resolved.
  // If so, the auto-stop already persisted the result — suppress the
  // manual branch's redundant persistResult so we don't double-fire an
  // error on top of the auto-stop's hint.
  const autoStopJustFired = useRef(false);

  const handleMic = useCallback(async () => {
    if (isRecording) {
      autoStopJustFired.current = false;
      const result = await stopRecording(applyState);
      if (autoStopJustFired.current) {
        // Auto-stop intervened during our await; its callback already
        // routed hint/error and persisted any successful entry.
        autoStopJustFired.current = false;
        return;
      }
      // Don't clobber a specific service-set error (e.g. "Didn't catch any
      // speech", a transcription failure message) with a generic one when the
      // result is null — finalizeRecording already set the right message.
      await persistResult(result, {});
      return;
    }

    const reset = emptyFlowMessage();
    setError(reset.error);
    setHint(reset.hint);
    setDuration(0);

    await startRecording(applyState, {
      onAutoStop: (result, reason) => {
        autoStopJustFired.current = true;
        const msg = messageForAutoStop(reason, result !== null);
        void persistResult(result, msg);
      },
      onApproachingLimit: (secondsRemaining) => {
        setHint(formatApproachingLimitMessage(secondsRemaining));
      },
    });
  }, [isRecording, applyState, persistResult]);

  return { isRecording, isTranscribing, duration, partialTranscript, hint, error, handleMic };
}
