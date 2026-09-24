import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer } from 'react';
import * as Sentry from '@sentry/react-native';
import {
  adoptLiveRecording,
  stopRecording,
  type RecordingState,
  type StartRecordingCallbacks,
} from '../services/recording';
import { addAppBreadcrumb } from '../services/sentry';
import {
  IDLE_LOCK_SCREEN_TAKE,
  isLockScreenTakeSaving,
  reduceLockScreenTake,
  type LockScreenTake,
} from '../components/recording/lockScreenTake';

/**
 * The take still running behind the App Lock screen, and a stop for it (GOO-738). App Lock
 * unmounts RecordingProvider as the app leaves the foreground, but an Android take keeps
 * capturing behind the lock, so the lock screen takes the take over and offers its own stop.
 *
 * Call it from a component that mounts with the lock view, never from AppLockGate itself. The
 * take has one UI box and the last `adoptLiveRecording` wins, so on unlock RecordingProvider's
 * layout-effect adoption has to be the final write. That holds only because this hook:
 * - adopts once, in a layout effect, when the lock view mounts. AppLockGate is the provider's
 *   parent, and a parent's layout effects run after its children's in the unlock commit.
 * - never writes the box again: no effect cleanup and no promise continuation touches it.
 *   Passive cleanups of the removed lock view run after the provider has adopted.
 *
 * Every take that can run while locked is seen by that one adoption: starts are dispatched
 * synchronously from taps inside the provider, which is unmounted for the whole lock.
 *
 * `onSavingChange` reports whether a stopped take is still saving, so the gate can hold Unlock:
 * a failed save is shown only here, and unlocking would unmount it.
 */
export function useLockScreenTake(onSavingChange: (saving: boolean) => void): {
  take: LockScreenTake;
  stop: () => void;
} {
  const [take, dispatch] = useReducer(reduceLockScreenTake, IDLE_LOCK_SCREEN_TAKE);

  const onState = useCallback((state: Partial<RecordingState>) => dispatch({ type: 'state', state }), []);
  const callbacks = useMemo<StartRecordingCallbacks>(() => ({
    onApproachingLimit: (secondsRemaining) => dispatch({ type: 'approachingLimit', secondsRemaining }),
    onAutoStop: (_result, reason, saved) => dispatch({ type: 'autoStopped', reason, saved }),
    onSaveSettled: (_takeKey, saved) => dispatch({ type: 'saveSettled', saved }),
  }), []);

  useLayoutEffect(() => {
    const live = adoptLiveRecording(onState, callbacks);
    if (!live) return;
    addAppBreadcrumb('recording', 'Live take found behind App Lock', { starting: !live.isRecording });
    dispatch({ type: 'adopted', state: live });
  }, [onState, callbacks]);

  const stop = useCallback(() => {
    dispatch({ type: 'stopTapped' });
    addAppBreadcrumb('recording', 'Recording stopped from the App Lock screen');
    // The save's outcome arrives through the adopted callbacks; this only catches a stop that
    // throws past recording.ts's own handling, which would otherwise leave the row saving forever.
    stopRecording(onState).catch((error: unknown) => {
      Sentry.captureException(error, { tags: { flow: 'lockScreenStop' } });
      dispatch({ type: 'saveSettled', saved: false });
    });
  }, [onState]);

  const saving = isLockScreenTakeSaving(take);
  useEffect(() => {
    onSavingChange(saving);
  }, [saving, onSavingChange]);
  useEffect(() => () => onSavingChange(false), [onSavingChange]);

  return { take, stop };
}
