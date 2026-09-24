import {
  IDLE_LOCK_SCREEN_TAKE,
  LOCK_SCREEN_SAVE_FAILED_MESSAGE,
  isLockScreenTakeSaving,
  lockScreenAutoStopLine,
  lockScreenTakeControl,
  reduceLockScreenTake,
  type LockScreenTake,
} from '../lockScreenTake';
import { RECORDING_OPENING_MESSAGE } from '../recordingSheetState';

const live = (duration = 42): LockScreenTake => ({ phase: 'live', duration, message: null });
const starting: LockScreenTake = { phase: 'starting', duration: 0, message: null };

describe('reduceLockScreenTake', () => {
  describe('adopting the take the lock screen found', () => {
    it('shows a committed take as live, at the time it had reached', () => {
      expect(reduceLockScreenTake(IDLE_LOCK_SCREEN_TAKE, { type: 'adopted', state: { isRecording: true, duration: 42 } }))
        .toEqual(live(42));
    });
    it('shows a take whose mic is still opening as starting', () => {
      expect(reduceLockScreenTake(IDLE_LOCK_SCREEN_TAKE, { type: 'adopted', state: { isRecording: false, duration: 0 } }))
        .toEqual(starting);
    });
    it('treats a missing duration as zero', () => {
      expect(reduceLockScreenTake(IDLE_LOCK_SCREEN_TAKE, { type: 'adopted', state: { isRecording: true } }))
        .toEqual(live(0));
    });
  });

  describe('state the take emits', () => {
    it('goes live when a starting take commits, taking its duration', () => {
      expect(reduceLockScreenTake(starting, { type: 'state', state: { isRecording: true, duration: 0 } })).toEqual(live(0));
    });
    it('keeps the time it had when the commit carries none', () => {
      expect(reduceLockScreenTake(live(7), { type: 'state', state: { isRecording: true } })).toEqual(live(7));
    });
    it('ticks the elapsed time of a live take', () => {
      expect(reduceLockScreenTake(live(42), { type: 'state', state: { duration: 43 } })).toEqual(live(43));
    });
    it('returns the same object for a tick that changes nothing, or for a level-meter update', () => {
      const take = live(42);
      expect(reduceLockScreenTake(take, { type: 'state', state: { duration: 42 } })).toBe(take);
      expect(reduceLockScreenTake(take, { type: 'state', state: { audioLevel: 0.4 } as never })).toBe(take);
    });
    it('ignores a duration outside a live take', () => {
      expect(reduceLockScreenTake(starting, { type: 'state', state: { duration: 3 } })).toBe(starting);
    });
    it('moves a live take that stopped to saving, until its save settles', () => {
      expect(reduceLockScreenTake(live(42), { type: 'state', state: { isRecording: false, isTranscribing: false } }))
        .toEqual({ phase: 'saving', duration: 42, message: null });
    });
    it('goes idle when a starting or cancelled take ends without committing', () => {
      const idle = { type: 'state', state: { isRecording: false } } as const;
      expect(reduceLockScreenTake(starting, idle)).toEqual(IDLE_LOCK_SCREEN_TAKE);
      expect(reduceLockScreenTake({ ...starting, phase: 'cancelling' }, idle)).toEqual(IDLE_LOCK_SCREEN_TAKE);
    });
    it('leaves a take already saving, saved or failed where it is on a repeated stop', () => {
      const stopped = { type: 'state', state: { isRecording: false } } as const;
      for (const phase of ['saving', 'saved', 'failed', 'idle'] as const) {
        const take: LockScreenTake = { phase, duration: 5, message: null };
        expect(reduceLockScreenTake(take, stopped)).toBe(take);
      }
    });
    it('fails with the message a failed start, stop or save reported', () => {
      expect(reduceLockScreenTake(starting, { type: 'state', state: { isRecording: false, error: 'Mic access is off.' } }))
        .toEqual({ phase: 'failed', duration: 0, message: 'Mic access is off.' });
      expect(reduceLockScreenTake({ phase: 'saving', duration: 9, message: null }, { type: 'state', state: { error: 'Could not save.' } }))
        .toEqual({ phase: 'failed', duration: 9, message: 'Could not save.' });
    });
    it('ignores a cleared error', () => {
      const take = live(3);
      expect(reduceLockScreenTake(take, { type: 'state', state: { error: null } })).toBe(take);
    });
  });

  describe('a stop tapped on the lock screen', () => {
    it('saves a live take', () => {
      expect(reduceLockScreenTake(live(42), { type: 'stopTapped' })).toEqual({ phase: 'saving', duration: 42, message: null });
    });
    it('cancels a take whose mic is still opening, which saves nothing', () => {
      expect(reduceLockScreenTake(starting, { type: 'stopTapped' })).toEqual({ ...starting, phase: 'cancelling' });
    });
    it('does nothing once the take is already ending', () => {
      for (const phase of ['idle', 'cancelling', 'saving', 'saved', 'failed'] as const) {
        const take: LockScreenTake = { phase, duration: 1, message: null };
        expect(reduceLockScreenTake(take, { type: 'stopTapped' })).toBe(take);
      }
    });
  });

  describe('the take approaching its limit', () => {
    it('shows the limit warning on a live take', () => {
      expect(reduceLockScreenTake(live(1500), { type: 'approachingLimit', secondsRemaining: 300 }).message)
        .toBe('Heads up: about 5 min until the 30 minute limit.');
    });
    it('ignores the warning once the take is no longer live', () => {
      const saving: LockScreenTake = { phase: 'saving', duration: 1500, message: null };
      expect(reduceLockScreenTake(saving, { type: 'approachingLimit', secondsRemaining: 300 })).toBe(saving);
    });
  });

  describe('the save settling', () => {
    it('shows a saved take as saved, dropping the limit warning', () => {
      const saving: LockScreenTake = { phase: 'saving', duration: 42, message: 'Heads up: about 5 min until the 30 minute limit.' };
      expect(reduceLockScreenTake(saving, { type: 'saveSettled', saved: true })).toEqual({ phase: 'saved', duration: 42, message: null });
    });
    it('keeps the error a failed save already reported', () => {
      const failed: LockScreenTake = { phase: 'failed', duration: 42, message: 'Could not save your recording. Try again.' };
      expect(reduceLockScreenTake(failed, { type: 'saveSettled', saved: false })).toEqual(failed);
    });
    it('says the save failed when nothing else did', () => {
      expect(reduceLockScreenTake({ phase: 'saving', duration: 42, message: null }, { type: 'saveSettled', saved: false }))
        .toEqual({ phase: 'failed', duration: 42, message: LOCK_SCREEN_SAVE_FAILED_MESSAGE });
    });
    it('shows a take that committed as a cancel landed as saved', () => {
      // The start committed just before Cancel was tapped, so the stop saved it after all.
      expect(reduceLockScreenTake(IDLE_LOCK_SCREEN_TAKE, { type: 'saveSettled', saved: true }).phase).toBe('saved');
    });
  });

  describe('the take stopping on its own', () => {
    it('says why a saved take stopped', () => {
      const saved: LockScreenTake = { phase: 'saved', duration: 1800, message: null };
      expect(reduceLockScreenTake(saved, { type: 'autoStopped', reason: 'capped', saved: true }))
        .toEqual({ ...saved, message: lockScreenAutoStopLine('capped') });
    });
    it('leaves a failed auto-stop on the error its save reported', () => {
      const failed: LockScreenTake = { phase: 'failed', duration: 1800, message: 'Could not save your recording. Try again.' };
      expect(reduceLockScreenTake(failed, { type: 'autoStopped', reason: 'capped', saved: false })).toBe(failed);
    });
  });
});

describe('lockScreenTakeControl', () => {
  it('offers Stop and save on a live take, with the time spoken as the sheet speaks it', () => {
    expect(lockScreenTakeControl(live(252))).toEqual({
      status: 'RECORDING',
      capturing: true,
      timerLabel: '4:12',
      timerAccessibilityLabel: 'Recording in progress, 4:12.',
      buttonLabel: 'Stop and save',
      buttonAccessibilityLabel: 'Stop and save recording',
      busy: false,
    });
  });
  it('offers Cancel while the mic is opening, since a stop then saves nothing', () => {
    expect(lockScreenTakeControl(starting)).toEqual({
      status: 'OPENING MIC',
      capturing: false,
      timerLabel: '…',
      timerAccessibilityLabel: RECORDING_OPENING_MESSAGE,
      buttonLabel: 'Cancel',
      buttonAccessibilityLabel: 'Cancel recording',
      busy: false,
    });
  });
  it('shows the button busy while a cancel or a save is under way', () => {
    expect(lockScreenTakeControl({ ...starting, phase: 'cancelling' })).toMatchObject({
      status: 'OPENING MIC', buttonLabel: 'Cancelling…', buttonAccessibilityLabel: 'Cancelling recording', busy: true,
    });
    expect(lockScreenTakeControl({ phase: 'saving', duration: 252, message: null })).toMatchObject({
      buttonLabel: 'Saving…', buttonAccessibilityLabel: 'Saving recording', busy: true,
    });
  });
  it('stops saying "recording" once the mic is off and the take is saving', () => {
    expect(lockScreenTakeControl({ phase: 'saving', duration: 252, message: null })).toMatchObject({
      status: 'SAVING',
      capturing: false,
      timerLabel: '4:12',
      timerAccessibilityLabel: 'Recording stopped at 4:12. Saving.',
    });
  });
  it('has no control when there is no take to stop', () => {
    for (const phase of ['idle', 'saved', 'failed'] as const) {
      expect(lockScreenTakeControl({ phase, duration: 1, message: null })).toBeNull();
    }
  });
});

describe('isLockScreenTakeSaving', () => {
  it('is true only while a stopped take is being saved', () => {
    expect(isLockScreenTakeSaving({ phase: 'saving', duration: 1, message: null })).toBe(true);
    for (const phase of ['idle', 'starting', 'cancelling', 'live', 'saved', 'failed'] as const) {
      expect(isLockScreenTakeSaving({ phase, duration: 1, message: null })).toBe(false);
    }
  });
});

describe('lockScreenAutoStopLine', () => {
  it('names each reason a take can stop without a tap', () => {
    expect(lockScreenAutoStopLine('capped')).toBe('Recording stopped at the 30 minute limit.');
    expect(lockScreenAutoStopLine('interrupted')).toBe('Recording stopped because another app used the microphone.');
    expect(lockScreenAutoStopLine('backgrounded')).toBe('Recording stopped because GoodParts was interrupted.');
  });
});
