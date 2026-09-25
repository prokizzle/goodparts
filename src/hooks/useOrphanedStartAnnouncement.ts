import { useEffect } from 'react';
import {
  useBlockedStartAnnouncement,
  type NoteRecordTap,
  type RecordFlowForAnnouncement,
} from './useBlockedStartAnnouncement';

/** What the hook reads of the recording flow (RecordingProvider): what the screens read, plus a
 *  start this mount adopted. */
export interface RecordFlowForOrphanedStart extends RecordFlowForAnnouncement {
  /** useRecordingFlow's adoptedStartPending: a start a previous mount dispatched, still opening
   *  the mic. The provider's takeInFlight counts it, as it counts a start dispatched here. */
  adoptedStartPending: boolean;
}

/**
 * Speaks the outcome of a start no screen is left to answer, from RecordingProvider, which
 * outlives every screen (GOO-732). RecordHeroFooter has no live region, so without this such a
 * start that fails is spoken by nobody. Two kinds:
 * - A tap whose screen went before its start settled (Back from the prompt screen while the mic
 *   opens). The screen's useBlockedStartAnnouncement hands it over, with the words it already
 *   spoke for it, through the function returned here, which the provider publishes as
 *   handOffRecordTap. A screen that stays answers its own.
 * - A start still opening the mic when App Lock remounted the provider, which the flow adopted. No
 *   tap on this mount dispatched it, so no screen listens for it.
 *
 * The rules are the screens' (afterRecordTap), on the status they show, so an older take's failed
 * save landing while such a start is in flight is heard here, as the tap in flight that
 * afterFailedSave leaves it to, and the start's own failure after it is heard too. No words are
 * spoken twice for one start, and one that records or is cancelled says nothing of its own.
 */
export function useOrphanedStartAnnouncement({ adoptedStartPending, ...flow }: RecordFlowForOrphanedStart): NoteRecordTap {
  const answer = useBlockedStartAnnouncement(flow);
  useEffect(() => {
    if (adoptedStartPending) answer('dispatched');
  }, [adoptedStartPending, answer]);
  return answer;
}
