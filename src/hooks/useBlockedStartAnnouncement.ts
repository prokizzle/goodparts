import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import {
  afterRecordTap,
  recordStatusAnnouncement,
  type RecordTapOutcome,
} from '../components/journal/recordStatusAnnouncement';

/** What the hook reads of the recording flow (useRecording). */
export interface RecordFlowForAnnouncement {
  error: string | null | undefined;
  hint: string | null | undefined;
  recording: boolean;
  takeInFlight: boolean;
}

/**
 * Speaks, to VoiceOver and TalkBack, the status a blocked record tap on this screen leaves
 * (afterRecordTap has the rules). Takes the recording flow's `error`, `hint`, `recording` and
 * `takeInFlight`, and returns the function a record control calls with how its tap went: the
 * gate from beginRecord's onRefused, or 'dispatched' from its onStart, which also runs on the
 * consent sheet's Accept.
 *
 * Scoped to taps made on this screen, not to every status change. Home stays mounted under the
 * prompt screen and reads the same status, so a change-driven announcement would speak twice,
 * and the voice model's "Preparing… 40%" hint would be spoken at every percent.
 */
export function useBlockedStartAnnouncement({
  error,
  hint,
  recording,
  takeInFlight,
}: RecordFlowForAnnouncement): (outcome: RecordTapOutcome) => void {
  // A new object per tap, so a second tap re-runs the effect even when the status is unchanged.
  const [tap, setTap] = useState<{ outcome: RecordTapOutcome } | null>(null);
  const status = recordStatusAnnouncement(error, hint);

  useEffect(() => {
    if (tap === null) return;
    const { say, keepListening } = afterRecordTap(tap.outcome, { status, recording, takeInFlight });
    if (say !== null) AccessibilityInfo.announceForAccessibility(say);
    if (!keepListening) setTap(null);
  }, [tap, status, recording, takeInFlight]);

  return useCallback((outcome: RecordTapOutcome) => setTap({ outcome }), []);
}
