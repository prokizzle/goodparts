import { useCallback, useEffect, useReducer } from 'react';
import { Motion } from '../../design-tokens/motion';

/**
 * Where the recording sheet is in its life (goodparts-jss, MOT-02). `open` while a take is live
 * or opening; `closing` for the moment after Stop while the sheet slides down out of the way of
 * the new take, which enters at the top; `hidden` once it has gone.
 */
export type RecordingSheetPresence = 'open' | 'closing' | 'hidden';

export interface RecordingSheetPresenceState {
  presence: RecordingSheetPresence;
  /** Bumped each time the sheet opens, so a take started during a close gets a fresh sheet
   *  rather than the one sliding away. */
  generation: number;
}

export type RecordingSheetPresenceEvent =
  | { type: 'visibility'; shown: boolean; reduceMotion: boolean | null }
  | { type: 'closed' };

export const INITIAL_RECORDING_SHEET_PRESENCE: RecordingSheetPresenceState = { presence: 'hidden', generation: 0 };

/**
 * How long a closing sheet may stay before it is taken down anyway: its close normally reports
 * itself well before this, and a lost report must not leave a sheet on screen with no take.
 */
export const RECORDING_SHEET_CLOSE_FALLBACK_MS = Motion.gentle * 3;

export function recordingSheetPresenceReducer(
  state: RecordingSheetPresenceState,
  event: RecordingSheetPresenceEvent,
): RecordingSheetPresenceState {
  if (event.type === 'closed') {
    return state.presence === 'closing' ? { ...state, presence: 'hidden' } : state;
  }
  if (event.shown) {
    return state.presence === 'open' ? state : { presence: 'open', generation: state.generation + 1 };
  }
  // Under Reduce Motion, and while the setting is unknown, the sheet goes at once.
  // A sheet already sliding goes at once if Reduce Motion turns on mid-slide (goodparts-gdq).
  if (event.reduceMotion === false && state.presence !== 'hidden') {
    return state.presence === 'closing' ? state : { ...state, presence: 'closing' };
  }
  return state.presence === 'hidden' ? state : { ...state, presence: 'hidden' };
}

/**
 * The provider's view of the sheet: mounted while `presence` is not `hidden`. `onClosed` is the
 * sheet's report that its slide has finished; a fallback timer stands in if it never comes.
 */
export function useRecordingSheetPresence(shown: boolean, reduceMotion: boolean | null) {
  const [state, dispatch] = useReducer(recordingSheetPresenceReducer, INITIAL_RECORDING_SHEET_PRESENCE);

  useEffect(() => {
    dispatch({ type: 'visibility', shown, reduceMotion });
  }, [shown, reduceMotion]);

  useEffect(() => {
    if (state.presence !== 'closing') return;
    const fallback = setTimeout(() => dispatch({ type: 'closed' }), RECORDING_SHEET_CLOSE_FALLBACK_MS);
    return () => clearTimeout(fallback);
  }, [state.presence]);

  const onClosed = useCallback(() => dispatch({ type: 'closed' }), []);

  return { ...state, onClosed };
}
