import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Platform } from 'react-native';
import { afterFailedSave } from '../components/journal/recordStatusAnnouncement';

/** What the hook reads of the recording flow (RecordingProvider). */
export interface RecordFlowForFailedSave {
  /** The flow's own error, not the provider's mergedError (see RecordFlowAfterFailedSave). */
  error: string | null;
  takeInFlight: boolean;
  /** The reflect modal is open, and shows the error itself. */
  reflectModalOpen: boolean;
}

/**
 * Speaks, to VoiceOver and TalkBack, the error a stopped take's failed save leaves (afterFailedSave
 * has the rules), whichever tab or surface stopped the take (GOO-732). RecordHeroFooter has no live
 * region, so nothing else speaks it, except the reflect modal's error row on Android.
 *
 * `failedSaves` counts stopped takes whose save failed; each increase is one to answer. Seeded with
 * the value it mounts with, so a mount (for example after App Lock) speaks nothing; a failure no
 * mount showed, which the flow reports just after it mounts, is an increase (GOO-753). The App Lock
 * screen uses it too, for a take it stopped.
 */
export function useFailedSaveAnnouncement(
  failedSaves: number,
  { error, takeInFlight, reflectModalOpen }: RecordFlowForFailedSave,
): void {
  const answered = useRef(failedSaves);
  // Bumped when the app comes back, to ask again.
  const [returns, setReturns] = useState(0);
  // Android only: RecordModal's InlineError is a live region there, as LockScreenRecording splits it.
  const shownInLiveRegion = Platform.OS === 'android' && reflectModalOpen;

  useEffect(() => {
    if (answered.current === failedSaves) return undefined;
    const { say, waitForForeground } = afterFailedSave({
      error,
      takeInFlight,
      shownInLiveRegion,
      appActive: AppState.currentState === 'active',
    });
    if (say !== null) AccessibilityInfo.announceForAccessibility(say);
    if (!waitForForeground) {
      answered.current = failedSaves;
      return undefined;
    }
    // Listening only while a failure waits, so ordinary app switches re-render nothing. RN sets
    // currentState before it calls the listeners, so the re-run reads 'active'.
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') setReturns((n) => n + 1);
    });
    return () => sub.remove();
  }, [failedSaves, error, takeInFlight, shownInLiveRegion, returns]);
}
