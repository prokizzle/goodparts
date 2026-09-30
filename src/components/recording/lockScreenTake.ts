import type { RecordingState } from '../../services/recording';
import {
  formatApproachingLimitMessage,
  formatRecordingDuration,
  type AutoStopReason,
} from '../../services/recordingFlowMessages';
import { RECORDING_MAX_DURATION_SEC } from '../../services/recordingTakeLifecycle';
import { RECORDING_OPENING_MESSAGE, recordingSheetAccessibilityLabel } from './recordingSheetState';

/**
 * A take still running behind the App Lock screen (GOO-738), as the lock screen shows it. App Lock
 * unmounts RecordingProvider, and with it the recording sheet, but an Android take can keep
 * capturing behind the lock. The lock screen takes the take over and offers its own stop, so the
 * mic is never left running with no reachable stop control.
 *
 * - `starting`: the mic is still opening. A stop then cancels the take and saves nothing.
 * - `cancelling`: Cancel was tapped and the start is tearing down.
 * - `live`: capturing. A stop saves it.
 * - `saving`: stopped; its WAV write and queue persist have not settled yet.
 * - `saved` / `failed`: how the save settled. `message` holds the error, or why the take stopped
 *   on its own.
 */
export type LockScreenTakePhase = 'idle' | 'starting' | 'cancelling' | 'live' | 'saving' | 'saved' | 'failed';

export interface LockScreenTake {
  readonly phase: LockScreenTakePhase;
  /** Elapsed seconds, as the take counts them: the same number its saved card will show. */
  readonly duration: number;
  readonly message: string | null;
}

export type LockScreenTakeEvent =
  /** What `adoptLiveRecording` returned when the lock screen took the take over. */
  | { readonly type: 'adopted'; readonly state: Partial<RecordingState> }
  /** A state the take emitted: its commit, a tick, a stop or an error. */
  | { readonly type: 'state'; readonly state: Partial<RecordingState> }
  | { readonly type: 'stopTapped' }
  | { readonly type: 'approachingLimit'; readonly secondsRemaining: number }
  | { readonly type: 'saveSettled'; readonly saved: boolean }
  | { readonly type: 'autoStopped'; readonly reason: AutoStopReason; readonly saved: boolean };

export const IDLE_LOCK_SCREEN_TAKE: LockScreenTake = { phase: 'idle', duration: 0, message: null };

export const LOCK_SCREEN_SAVED_MESSAGE = 'Recording saved. It will appear in your journal after you unlock.';
/** Only for a failed save that reported no error of its own. */
export const LOCK_SCREEN_SAVE_FAILED_MESSAGE = 'Could not save your recording.';

const LIMIT_MINUTES = Math.round(RECORDING_MAX_DURATION_SEC / 60);

/** Why a saved take stopped without a tap, shown above the saved message. */
export function lockScreenAutoStopLine(reason: AutoStopReason): string {
  if (reason === 'capped') return `Recording stopped at the ${LIMIT_MINUTES} minute limit.`;
  if (reason === 'interrupted') return 'Recording stopped because another app used the microphone.';
  return 'Recording stopped because GoodParts was interrupted.';
}

function reduceState(take: LockScreenTake, state: Partial<RecordingState>): LockScreenTake {
  if (typeof state.error === 'string') return { ...take, phase: 'failed', message: state.error };
  if (state.isRecording === true) {
    return {
      phase: 'live',
      duration: state.duration ?? take.duration,
      message: take.phase === 'live' ? take.message : null,
    };
  }
  if (state.isRecording === false) {
    if (take.phase === 'live') return { ...take, phase: 'saving' };
    if (take.phase === 'starting' || take.phase === 'cancelling') return IDLE_LOCK_SCREEN_TAKE;
    return take;
  }
  // Ticks only move a live take; a level-meter update (about 15 a second on Android) changes
  // nothing, so returning the same object skips the re-render.
  if (take.phase === 'live' && typeof state.duration === 'number' && state.duration !== take.duration) {
    return { ...take, duration: state.duration };
  }
  return take;
}

export function reduceLockScreenTake(take: LockScreenTake, event: LockScreenTakeEvent): LockScreenTake {
  switch (event.type) {
    case 'adopted':
      return event.state.isRecording
        ? { phase: 'live', duration: event.state.duration ?? 0, message: null }
        : { phase: 'starting', duration: 0, message: null };
    case 'state':
      return reduceState(take, event.state);
    case 'stopTapped':
      if (take.phase === 'live') return { ...take, phase: 'saving' };
      if (take.phase === 'starting') return { ...take, phase: 'cancelling' };
      return take;
    case 'approachingLimit':
      return take.phase === 'live' ? { ...take, message: formatApproachingLimitMessage(event.secondsRemaining) } : take;
    case 'saveSettled':
      if (event.saved) return { phase: 'saved', duration: take.duration, message: null };
      // A failed save usually reported its error first; keep that rather than a vaguer one.
      return {
        phase: 'failed',
        duration: take.duration,
        message: take.phase === 'failed' && take.message !== null ? take.message : LOCK_SCREEN_SAVE_FAILED_MESSAGE,
      };
    case 'autoStopped':
      // The take's own save outcome arrives first; this only adds why it stopped.
      return event.saved ? { phase: 'saved', duration: take.duration, message: lockScreenAutoStopLine(event.reason) } : take;
  }
}

/** A stopped take is being saved: an unlock now would unmount the one place its failure shows. */
export function isLockScreenTakeSaving(take: LockScreenTake): boolean {
  return take.phase === 'saving';
}

/** The recording row's labels while there is a take to stop or cancel, or one being saved. */
export interface LockScreenTakeControl {
  readonly status: string;
  /** The live dot is red only while the mic is capturing. */
  readonly capturing: boolean;
  readonly timerLabel: string;
  readonly timerAccessibilityLabel: string;
  readonly buttonLabel: string;
  readonly buttonAccessibilityLabel: string;
  readonly busy: boolean;
}

export function lockScreenTakeControl(take: LockScreenTake): LockScreenTakeControl | null {
  if (take.phase === 'starting' || take.phase === 'cancelling') {
    const cancelling = take.phase === 'cancelling';
    return {
      status: 'OPENING MIC',
      capturing: false,
      timerLabel: '…',
      timerAccessibilityLabel: RECORDING_OPENING_MESSAGE,
      buttonLabel: cancelling ? 'Cancelling…' : 'Cancel',
      buttonAccessibilityLabel: cancelling ? 'Cancelling recording' : 'Cancel recording',
      busy: cancelling,
    };
  }
  const timerLabel = formatRecordingDuration(take.duration);
  if (take.phase === 'live') {
    return {
      status: 'RECORDING',
      capturing: true,
      timerLabel,
      timerAccessibilityLabel: recordingSheetAccessibilityLabel(timerLabel, true),
      buttonLabel: 'Stop and save',
      buttonAccessibilityLabel: 'Stop and save recording',
      busy: false,
    };
  }
  if (take.phase === 'saving') {
    // The mic is already off: saying "recording" here would tell a screen-reader user it isn't.
    return {
      status: 'SAVING',
      capturing: false,
      timerLabel,
      timerAccessibilityLabel: `Recording stopped at ${timerLabel}. Saving.`,
      buttonLabel: 'Saving…',
      buttonAccessibilityLabel: 'Saving recording',
      busy: true,
    };
  }
  return null;
}
