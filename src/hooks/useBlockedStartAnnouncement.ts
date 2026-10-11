import { useCallback, useEffect, useRef, useState } from 'react';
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
 * Answers a record tap: how it went, and, for a tap a screen handed over as it went, what that
 * screen already said for it.
 */
export type NoteRecordTap = (outcome: RecordTapOutcome, said?: string | null) => void;

/**
 * Speaks, to VoiceOver and TalkBack, the status a blocked record tap on this screen leaves
 * (afterRecordTap has the rules). Takes the recording flow's `error`, `hint`, `recording` and
 * `takeInFlight`, and returns the function a record control calls with how its tap went: the
 * gate from beginRecord's onRefused, or 'dispatched' from its onStart.
 *
 * Scoped to taps made on this screen, not to every status change. Home stays mounted under the
 * prompt screen and reads the same status, so a change-driven announcement would speak twice,
 * and the voice model's "Preparing… 40%" hint would be spoken at every percent. A tap the
 * recording kill switch refused ('paused', GOO-1019) is answered like the model's refusal: the
 * provider's RECORDING_PAUSED_MESSAGE, in the render after the tap. A tap remembers
 * the words spoken for it and never speaks them again: a dispatched start listens until it settles,
 * and the status can hold still across renders, or come back (GOO-732). A new tap starts afresh,
 * so a second tap refused the same way is spoken again.
 *
 * `handOff` (RecordingProvider's handOffRecordTap) takes a tap this screen leaves unanswered as it
 * unmounts: Back while its start is still opening the mic, which can take up to a minute. It takes
 * the words already spoken for the tap too, so the provider, which outlives every screen and
 * answers it by the same rules, does not speak them a second time (GOO-732). A tap handed off stays
 * handed off: if this screen's effects run again, it does not answer that tap too.
 */
export function useBlockedStartAnnouncement(
  { error, hint, recording, takeInFlight }: RecordFlowForAnnouncement,
  handOff?: (outcome: RecordTapOutcome, said: string | null) => void,
): NoteRecordTap {
  // A new object per tap, so a second tap re-runs the effect even when the status is unchanged.
  const [tap, setTap] = useState<{ outcome: RecordTapOutcome } | null>(null);
  // The tap still waiting for its answer, which the unmount below reads. Null once it is answered or
  // handed off, so the state's copy of it is then left alone.
  const waiting = useRef<{ outcome: RecordTapOutcome } | null>(null);
  // What was spoken for the tap waiting, set afresh by each tap.
  const said = useRef<string | null>(null);
  const handOffRef = useRef(handOff);
  handOffRef.current = handOff;
  const status = recordStatusAnnouncement(error, hint);

  useEffect(() => {
    if (tap === null || tap !== waiting.current) return;
    const { say, keepListening } = afterRecordTap(tap.outcome, { status, recording, takeInFlight }, said.current);
    if (say !== null) {
      AccessibilityInfo.announceForAccessibility(say);
      said.current = say;
    }
    if (keepListening) return;
    waiting.current = null;
    setTap(null);
  }, [tap, status, recording, takeInFlight]);

  // Runs only as the screen goes: StrictMode's rehearsal of it comes on mount, before any tap.
  useEffect(
    () => () => {
      const left = waiting.current;
      waiting.current = null;
      if (left !== null) handOffRef.current?.(left.outcome, said.current);
    },
    [],
  );

  return useCallback((outcome: RecordTapOutcome, alreadySaid: string | null = null) => {
    const next = { outcome };
    waiting.current = next;
    said.current = alreadySaid;
    setTap(next);
  }, []);
}
