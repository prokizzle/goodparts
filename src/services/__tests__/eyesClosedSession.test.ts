import {
  createInitialSessionState,
  transitionSession,
  isSessionActive,
  canSurviveScreenOff,
  isRecoverableTake,
  DEFAULT_SESSION_CONFIG,
  type SessionState,
  type SessionConfig,
} from '../eyesClosedSession';

describe('eyesClosedSession', () => {
  const now = 1_000_000;

  describe('helper functions', () => {
    it('creates initial idle session state', () => {
      const initial = createInitialSessionState();
      expect(initial.phase).toBe('idle');
      expect(initial.mode).toBe('normal');
      expect(initial.durationSec).toBe(0);
      expect(initial.audioChunksCount).toBe(0);
      expect(initial.audioBytesCount).toBe(0);
      expect(initial.interruptionReason).toBeNull();
      expect(initial.interruptionStartedAt).toBeNull();
      expect(initial.leaveArmedAt).toBeNull();
      expect(initial.recoverable).toBe(false);
      expect(initial.error).toBeNull();
    });

    it('identifies active session phases', () => {
      expect(isSessionActive('recording')).toBe(true);
      expect(isSessionActive('interrupted')).toBe(true);
      expect(isSessionActive('resumed')).toBe(true);
      expect(isSessionActive('idle')).toBe(false);
      expect(isSessionActive('stopped')).toBe(false);
      expect(isSessionActive('submitting')).toBe(false);
      expect(isSessionActive('parked')).toBe(false);
    });

    it('identifies whether mode can survive screen-off', () => {
      expect(canSurviveScreenOff('eyes-closed')).toBe(true);
      expect(canSurviveScreenOff('normal')).toBe(false);
    });

    it('identifies recoverable takes', () => {
      const empty = createInitialSessionState();
      expect(isRecoverableTake(empty)).toBe(false);

      const withAudio: SessionState = {
        ...empty,
        audioChunksCount: 5,
        audioBytesCount: 16000,
        recoverable: true,
      };
      expect(isRecoverableTake(withAudio)).toBe(true);

      const zeroBytes: SessionState = {
        ...empty,
        audioChunksCount: 5,
        audioBytesCount: 0,
        recoverable: true,
      };
      expect(isRecoverableTake(zeroBytes)).toBe(false);
    });
  });

  describe('RESET event', () => {
    it('resets from any phase back to clean idle state', () => {
      const interruptedState: SessionState = {
        phase: 'interrupted',
        mode: 'eyes-closed',
        durationSec: 42,
        audioChunksCount: 10,
        audioBytesCount: 32000,
        interruptionReason: 'audio_focus_loss',
        interruptionStartedAt: now,
        leaveArmedAt: now,
        recoverable: true,
        error: 'some err',
      };

      const { state, actions } = transitionSession(interruptedState, {
        type: 'RESET',
        timestamp: now + 500,
      });

      expect(state).toEqual(createInitialSessionState());
      expect(actions).toEqual([{ type: 'notify_state_change', state: createInitialSessionState() }]);
    });
  });

  describe('idle phase transitions', () => {
    it('starts recording in normal mode and holds screen awake', () => {
      const idle = createInitialSessionState();
      const { state, actions } = transitionSession(idle, {
        type: 'START',
        mode: 'normal',
        timestamp: now,
      });

      expect(state.phase).toBe('recording');
      expect(state.mode).toBe('normal');
      expect(actions).toEqual([
        { type: 'start_audio_capture' },
        { type: 'hold_screen_awake' },
        { type: 'notify_state_change', state },
      ]);
    });

    it('starts recording in eyes-closed mode and releases screen awake for screen-off', () => {
      const idle = createInitialSessionState();
      const { state, actions } = transitionSession(idle, {
        type: 'START',
        mode: 'eyes-closed',
        timestamp: now,
      });

      expect(state.phase).toBe('recording');
      expect(state.mode).toBe('eyes-closed');
      expect(actions).toEqual([
        { type: 'start_audio_capture' },
        { type: 'release_screen_awake' },
        { type: 'notify_state_change', state },
      ]);
    });

    it('ignores unexpected events while idle', () => {
      const idle = createInitialSessionState();
      const { state, actions } = transitionSession(idle, {
        type: 'USER_STOP',
        timestamp: now,
      });

      expect(state).toBe(idle);
      expect(actions).toEqual([]);
    });
  });

  describe('recording phase transitions', () => {
    let recordingState: SessionState;

    beforeEach(() => {
      const res = transitionSession(createInitialSessionState(), {
        type: 'START',
        mode: 'eyes-closed',
        timestamp: now,
      });
      recordingState = res.state;
    });

    it('buffers audio chunks and updates byte counts and recoverable status', () => {
      const step1 = transitionSession(recordingState, {
        type: 'AUDIO_CHUNK',
        bytes: 2048,
        timestamp: now + 100,
      });

      expect(step1.state.audioChunksCount).toBe(1);
      expect(step1.state.audioBytesCount).toBe(2048);
      expect(step1.state.recoverable).toBe(true);
      expect(step1.actions).toEqual([]);

      const step2 = transitionSession(step1.state, {
        type: 'AUDIO_CHUNK',
        bytes: 2048,
        timestamp: now + 200,
      });

      expect(step2.state.audioChunksCount).toBe(2);
      expect(step2.state.audioBytesCount).toBe(4096);
    });

    it('clamps negative audio bytes to zero', () => {
      const res = transitionSession(recordingState, {
        type: 'AUDIO_CHUNK',
        bytes: -500,
        timestamp: now + 100,
      });
      expect(res.state.audioBytesCount).toBe(0);
    });

    it('updates duration seconds during recording', () => {
      const res = transitionSession(recordingState, {
        type: 'TICK_DURATION',
        durationSec: 15,
        timestamp: now + 15000,
      });

      expect(res.state.durationSec).toBe(15);
      expect(res.actions).toEqual([]);
    });

    it('clamps negative duration seconds to zero', () => {
      const res = transitionSession(recordingState, {
        type: 'TICK_DURATION',
        durationSec: -5,
        timestamp: now + 1000,
      });

      expect(res.state.durationSec).toBe(0);
    });

    it('triggers submitting when duration exceeds maxDurationSec (hard cap)', () => {
      const res = transitionSession(
        recordingState,
        {
          type: 'TICK_DURATION',
          durationSec: 1801,
          timestamp: now + 1800_000,
        },
        DEFAULT_SESSION_CONFIG
      );

      expect(res.state.phase).toBe('submitting');
      expect(res.state.durationSec).toBe(1800);
      expect(res.actions).toContainEqual({
        type: 'finalize_and_submit',
        reason: 'hard_cap',
      });
    });

    it('triggers submitting on HARD_CAP_EXCEEDED event', () => {
      const res = transitionSession({ ...recordingState, durationSec: 1901 }, {
        type: 'HARD_CAP_EXCEEDED',
        timestamp: now + 1800_000,
      });

      expect(res.state.phase).toBe('submitting');
      expect(res.state.durationSec).toBe(DEFAULT_SESSION_CONFIG.maxDurationSec);
      expect(res.actions).toContainEqual({
        type: 'finalize_and_submit',
        reason: 'hard_cap',
      });
    });

    it('stops and submits on USER_STOP when audio is recoverable', () => {
      const withAudio: SessionState = {
        ...recordingState,
        audioChunksCount: 3,
        audioBytesCount: 6000,
        recoverable: true,
      };

      const res = transitionSession(withAudio, {
        type: 'USER_STOP',
        timestamp: now + 1000,
      });

      expect(res.state.phase).toBe('submitting');
      expect(res.actions).toEqual([
        { type: 'cancel_leave_timer' },
        { type: 'stop_audio_capture' },
        { type: 'finalize_and_submit', reason: 'user_stop' },
        { type: 'notify_state_change', state: res.state },
      ]);
    });

    it('discards empty session on USER_STOP when no audio was captured', () => {
      const res = transitionSession(recordingState, {
        type: 'USER_STOP',
        timestamp: now + 500,
      });

      expect(res.state.phase).toBe('idle');
      expect(res.actions).toEqual([
        { type: 'cancel_leave_timer' },
        { type: 'stop_audio_capture' },
        { type: 'discard_empty_session' },
        { type: 'notify_state_change', state: createInitialSessionState() },
      ]);
    });

    describe('screen lock and AppState in eyes-closed mode', () => {
      it('survives screen lock without interrupting recording in eyes-closed mode', () => {
        const res = transitionSession(recordingState, {
          type: 'SCREEN_LOCK',
          locked: true,
          timestamp: now + 1000,
        });

        expect(res.state.phase).toBe('recording');
        expect(res.actions).toEqual([{ type: 'release_screen_awake' }]);
      });

      it('ignores unlocked SCREEN_LOCK event', () => {
        const res = transitionSession(recordingState, {
          type: 'SCREEN_LOCK',
          locked: false,
          timestamp: now + 1000,
        });
        expect(res.state.phase).toBe('recording');
        expect(res.actions).toEqual([]);
      });

      it('survives APP_STATE_CHANGE with isScreenLock true in eyes-closed mode', () => {
        const res = transitionSession(recordingState, {
          type: 'APP_STATE_CHANGE',
          previous: 'active',
          current: 'inactive',
          isScreenLock: true,
          timestamp: now + 1000,
        });

        expect(res.state.phase).toBe('recording');
        expect(res.actions).toEqual([{ type: 'release_screen_awake' }]);
      });

      it('arms intentional leave timer when app is backgrounded without screen lock in eyes-closed mode', () => {
        const res = transitionSession(recordingState, {
          type: 'APP_STATE_CHANGE',
          previous: 'active',
          current: 'background',
          isScreenLock: false,
          timestamp: now + 1000,
        });

        expect(res.state.phase).toBe('interrupted');
        expect(res.state.interruptionReason).toBe('app_background');
        expect(res.state.leaveArmedAt).toBe(now + 1000);
        expect(res.actions).toEqual([
          { type: 'arm_leave_timer', timeoutMs: DEFAULT_SESSION_CONFIG.intentionalLeaveTimeoutMs },
          { type: 'notify_state_change', state: res.state },
        ]);
      });
    });

    describe('screen lock and AppState in normal mode', () => {
      let normalState: SessionState;

      beforeEach(() => {
        const res = transitionSession(createInitialSessionState(), {
          type: 'START',
          mode: 'normal',
          timestamp: now,
        });
        normalState = res.state;
      });

      it('interrupts on screen lock in normal mode', () => {
        const res = transitionSession(normalState, {
          type: 'SCREEN_LOCK',
          locked: true,
          timestamp: now + 1000,
        });

        expect(res.state.phase).toBe('interrupted');
        expect(res.state.interruptionReason).toBe('screen_lock');
        expect(res.actions).toContainEqual({
          type: 'arm_leave_timer',
          timeoutMs: DEFAULT_SESSION_CONFIG.briefInterruptionGraceMs,
        });
      });

      it('arms brief grace timer on background in normal mode when grace > 0', () => {
        const res = transitionSession(normalState, {
          type: 'APP_STATE_CHANGE',
          previous: 'active',
          current: 'background',
          timestamp: now + 1000,
        });

        expect(res.state.phase).toBe('interrupted');
        expect(res.state.interruptionReason).toBe('app_background');
        expect(res.actions).toContainEqual({
          type: 'arm_leave_timer',
          timeoutMs: DEFAULT_SESSION_CONFIG.briefInterruptionGraceMs,
        });
      });

      it('auto-submits immediately on background in normal mode when grace is zero', () => {
        const zeroGraceConfig: SessionConfig = {
          ...DEFAULT_SESSION_CONFIG,
          briefInterruptionGraceMs: 0,
        };
        const withAudio: SessionState = {
          ...normalState,
          audioChunksCount: 5,
          audioBytesCount: 10000,
          recoverable: true,
        };

        const res = transitionSession(
          withAudio,
          {
            type: 'APP_STATE_CHANGE',
            previous: 'active',
            current: 'background',
            timestamp: now + 1000,
          },
          zeroGraceConfig
        );

        expect(res.state.phase).toBe('submitting');
        expect(res.actions).toContainEqual({
          type: 'finalize_and_submit',
          reason: 'intentional_leave',
        });
      });

      it('ignores AppState change if current equals previous', () => {
        const res = transitionSession(normalState, {
          type: 'APP_STATE_CHANGE',
          previous: 'active',
          current: 'active',
          timestamp: now + 1000,
        });
        expect(res.state).toBe(normalState);
        expect(res.actions).toEqual([]);
      });

      it('ignores AppState change if transitioning to an unhandled state like active while already active', () => {
        const res = transitionSession(normalState, {
          type: 'APP_STATE_CHANGE',
          previous: 'unknown',
          current: 'active',
          timestamp: now + 1000,
        });
        expect(res.state).toBe(normalState);
        expect(res.actions).toEqual([]);
      });
    });

    describe('audio focus interruptions', () => {
      it('interrupts on audio focus loss', () => {
        const res = transitionSession(recordingState, {
          type: 'AUDIO_FOCUS_CHANGE',
          focusType: 'loss',
          timestamp: now + 1000,
        });

        expect(res.state.phase).toBe('interrupted');
        expect(res.state.interruptionReason).toBe('audio_focus_loss');
        expect(res.actions).toContainEqual({
          type: 'arm_leave_timer',
          timeoutMs: DEFAULT_SESSION_CONFIG.briefInterruptionGraceMs,
        });
      });

      it('interrupts on audio focus silenced (HAL client silenced)', () => {
        const res = transitionSession(recordingState, {
          type: 'AUDIO_FOCUS_CHANGE',
          focusType: 'silenced',
          timestamp: now + 1000,
        });

        expect(res.state.phase).toBe('interrupted');
        expect(res.state.interruptionReason).toBe('system_silenced');
      });

      it('ignores non-interrupting audio focus changes like gain or ducking', () => {
        const res = transitionSession(recordingState, {
          type: 'AUDIO_FOCUS_CHANGE',
          focusType: 'gain',
          timestamp: now + 1000,
        });

        expect(res.state.phase).toBe('recording');
        expect(res.actions).toEqual([]);
      });

      it('interrupts on INTERRUPTION_BEGIN', () => {
        const res = transitionSession(recordingState, {
          type: 'INTERRUPTION_BEGIN',
          reason: 'external_dialog',
          timestamp: now + 1000,
        });

        expect(res.state.phase).toBe('interrupted');
        expect(res.state.interruptionReason).toBe('external_dialog');
      });
    });

    it('ignores unknown event in recording phase', () => {
      const res = transitionSession(recordingState, {
        type: 'FINALIZE_COMPLETE',
        success: true,
        timestamp: now,
      });
      expect(res.state).toBe(recordingState);
      expect(res.actions).toEqual([]);
    });
  });

  describe('interrupted phase transitions', () => {
    let interruptedWithAudio: SessionState;

    beforeEach(() => {
      interruptedWithAudio = {
        phase: 'interrupted',
        mode: 'eyes-closed',
        durationSec: 10,
        audioChunksCount: 5,
        audioBytesCount: 16000,
        interruptionReason: 'audio_focus_loss',
        interruptionStartedAt: now,
        leaveArmedAt: now,
        recoverable: true,
        error: null,
      };
    });

    it('buffers trailing audio chunks during interruption', () => {
      const res = transitionSession(interruptedWithAudio, {
        type: 'AUDIO_CHUNK',
        bytes: 1024,
        timestamp: now + 50,
      });

      expect(res.state.audioChunksCount).toBe(6);
      expect(res.state.audioBytesCount).toBe(17024);
      expect(res.actions).toEqual([]);
    });

    it('resumes when app state returns to active', () => {
      const res = transitionSession(interruptedWithAudio, {
        type: 'APP_STATE_CHANGE',
        previous: 'background',
        current: 'active',
        timestamp: now + 500,
      });

      expect(res.state.phase).toBe('resumed');
      expect(res.state.interruptionReason).toBeNull();
      expect(res.state.leaveArmedAt).toBeNull();
      expect(res.actions).toEqual([
        { type: 'cancel_leave_timer' },
        { type: 'notify_state_change', state: res.state },
      ]);
    });

    it('ignores no-op app state change while interrupted', () => {
      const res = transitionSession(interruptedWithAudio, {
        type: 'APP_STATE_CHANGE',
        previous: 'background',
        current: 'background',
        timestamp: now + 500,
      });
      expect(res.state).toBe(interruptedWithAudio);
      expect(res.actions).toEqual([]);
    });

    it('ignores non-active app state change while interrupted', () => {
      const res = transitionSession(interruptedWithAudio, {
        type: 'APP_STATE_CHANGE',
        previous: 'inactive',
        current: 'background',
        timestamp: now + 500,
      });
      expect(res.state).toBe(interruptedWithAudio);
      expect(res.actions).toEqual([]);
    });

    it('resumes on AUDIO_FOCUS_CHANGE gain', () => {
      const res = transitionSession(interruptedWithAudio, {
        type: 'AUDIO_FOCUS_CHANGE',
        focusType: 'gain',
        timestamp: now + 500,
      });

      expect(res.state.phase).toBe('resumed');
      expect(res.actions).toContainEqual({ type: 'cancel_leave_timer' });
    });

    it('ignores other audio focus changes while interrupted', () => {
      const res = transitionSession(interruptedWithAudio, {
        type: 'AUDIO_FOCUS_CHANGE',
        focusType: 'loss',
        timestamp: now + 500,
      });
      expect(res.state).toBe(interruptedWithAudio);
      expect(res.actions).toEqual([]);
    });

    it('resumes on INTERRUPTION_END', () => {
      const res = transitionSession(interruptedWithAudio, {
        type: 'INTERRUPTION_END',
        timestamp: now + 500,
      });

      expect(res.state.phase).toBe('resumed');
      expect(res.actions).toContainEqual({ type: 'cancel_leave_timer' });
    });

    it('resumes on RESUME_ATTEMPT success', () => {
      const res = transitionSession(interruptedWithAudio, {
        type: 'RESUME_ATTEMPT',
        success: true,
        timestamp: now + 500,
      });

      expect(res.state.phase).toBe('resumed');
      expect(res.state.error).toBeNull();
      expect(res.actions).toContainEqual({ type: 'cancel_leave_timer' });
    });

    describe('Fail-safe recovery invariant (Criterion 3)', () => {
      it('never deletes recoverable audio when restore fails — finalizes take for submission', () => {
        const res = transitionSession(interruptedWithAudio, {
          type: 'RESUME_ATTEMPT',
          success: false,
          error: 'Mic could not be reopened',
          timestamp: now + 500,
        });

        expect(res.state.phase).toBe('submitting');
        expect(res.state.error).toBe('Mic could not be reopened');
        expect(res.state.audioChunksCount).toBe(5);
        expect(res.state.audioBytesCount).toBe(16000);
        expect(res.actions).toEqual([
          { type: 'cancel_leave_timer' },
          { type: 'stop_audio_capture' },
          { type: 'finalize_and_submit', reason: 'failed_restore' },
          { type: 'notify_state_change', state: res.state },
        ]);
      });

      it('uses default error string when error is omitted on failed restore', () => {
        const res = transitionSession(interruptedWithAudio, {
          type: 'RESUME_ATTEMPT',
          success: false,
          timestamp: now + 500,
        });

        expect(res.state.phase).toBe('submitting');
        expect(res.state.error).toBe('Failed to restore recording session');
      });

      it('discards empty take when restore fails and no audio was captured', () => {
        const emptyInterrupted: SessionState = {
          ...interruptedWithAudio,
          audioChunksCount: 0,
          audioBytesCount: 0,
          recoverable: false,
        };

        const res = transitionSession(emptyInterrupted, {
          type: 'RESUME_ATTEMPT',
          success: false,
          error: 'Mic init failed',
          timestamp: now + 500,
        });

        expect(res.state.phase).toBe('idle');
        expect(res.state.error).toBe('Mic init failed');
        expect(res.actions).toEqual([
          { type: 'cancel_leave_timer' },
          { type: 'stop_audio_capture' },
          { type: 'discard_empty_session' },
          { type: 'notify_state_change', state: res.state },
        ]);

        const resNoErr = transitionSession(emptyInterrupted, {
          type: 'RESUME_ATTEMPT',
          success: false,
          timestamp: now + 500,
        });
        expect(resNoErr.state.error).toBe('Failed to restore recording session');
      });
    });

    describe('leave timeout and user stop in interrupted phase', () => {
      it('submits take on LEAVE_TIMEOUT_EXPIRED if audio was captured', () => {
        const res = transitionSession(interruptedWithAudio, {
          type: 'LEAVE_TIMEOUT_EXPIRED',
          timestamp: now + 35_000,
        });

        expect(res.state.phase).toBe('submitting');
        expect(res.actions).toContainEqual({
          type: 'finalize_and_submit',
          reason: 'intentional_leave',
        });
      });

      it('discards on LEAVE_TIMEOUT_EXPIRED if no audio was captured', () => {
        const emptyInterrupted: SessionState = {
          ...interruptedWithAudio,
          audioChunksCount: 0,
          audioBytesCount: 0,
          recoverable: false,
        };

        const res = transitionSession(emptyInterrupted, {
          type: 'LEAVE_TIMEOUT_EXPIRED',
          timestamp: now + 35_000,
        });

        expect(res.state.phase).toBe('idle');
        expect(res.actions).toContainEqual({ type: 'discard_empty_session' });
      });

      it('submits on USER_STOP while interrupted if audio was captured', () => {
        const res = transitionSession(interruptedWithAudio, {
          type: 'USER_STOP',
          timestamp: now + 2000,
        });

        expect(res.state.phase).toBe('submitting');
        expect(res.actions).toContainEqual({
          type: 'finalize_and_submit',
          reason: 'user_stop',
        });
      });

      it('discards on USER_STOP while interrupted if no audio was captured', () => {
        const emptyInterrupted: SessionState = {
          ...interruptedWithAudio,
          audioChunksCount: 0,
          audioBytesCount: 0,
          recoverable: false,
        };

        const res = transitionSession(emptyInterrupted, {
          type: 'USER_STOP',
          timestamp: now + 2000,
        });

        expect(res.state.phase).toBe('idle');
        expect(res.actions).toContainEqual({ type: 'discard_empty_session' });
      });
    });

    it('ignores unknown event in interrupted phase', () => {
      const res = transitionSession(interruptedWithAudio, {
        type: 'HARD_CAP_EXCEEDED',
        timestamp: now,
      });
      expect(res.state).toBe(interruptedWithAudio);
      expect(res.actions).toEqual([]);
    });
  });

  describe('resumed phase transitions', () => {
    let resumedState: SessionState;

    beforeEach(() => {
      resumedState = {
        phase: 'resumed',
        mode: 'eyes-closed',
        durationSec: 10,
        audioChunksCount: 5,
        audioBytesCount: 16000,
        interruptionReason: null,
        interruptionStartedAt: null,
        leaveArmedAt: null,
        recoverable: true,
        error: null,
      };
    });

    it('transitions back to recording on AUDIO_CHUNK', () => {
      const res = transitionSession(resumedState, {
        type: 'AUDIO_CHUNK',
        bytes: 1024,
        timestamp: now + 100,
      });

      expect(res.state.phase).toBe('recording');
      expect(res.state.audioChunksCount).toBe(6);
      expect(res.state.audioBytesCount).toBe(17024);
      expect(res.actions).toContainEqual({ type: 'notify_state_change', state: res.state });
    });

    it('transitions back to recording on TICK_DURATION', () => {
      const res = transitionSession(resumedState, {
        type: 'TICK_DURATION',
        durationSec: 11,
        timestamp: now + 1000,
      });

      expect(res.state.phase).toBe('recording');
      expect(res.state.durationSec).toBe(11);
    });

    it('keeps the hard-cap notification when resumed duration reaches the limit', () => {
      const res = transitionSession(resumedState, {
        type: 'TICK_DURATION',
        durationSec: DEFAULT_SESSION_CONFIG.maxDurationSec,
        timestamp: now + 1800_000,
      });

      expect(res.state.phase).toBe('submitting');
      expect(res.actions).toContainEqual({ type: 'notify_state_change', state: res.state });
    });

    it('stops on USER_STOP when resumed', () => {
      const res = transitionSession(resumedState, {
        type: 'USER_STOP',
        timestamp: now + 1000,
      });

      expect(res.state.phase).toBe('submitting');
      expect(res.actions).toContainEqual({
        type: 'finalize_and_submit',
        reason: 'user_stop',
      });
    });

    it('discards on USER_STOP when resumed if empty', () => {
      const emptyResumed: SessionState = {
        ...resumedState,
        audioChunksCount: 0,
        audioBytesCount: 0,
        recoverable: false,
      };
      const res = transitionSession(emptyResumed, {
        type: 'USER_STOP',
        timestamp: now + 1000,
      });

      expect(res.state.phase).toBe('idle');
      expect(res.actions).toContainEqual({ type: 'discard_empty_session' });
    });

    it('handles HARD_CAP_EXCEEDED when resumed', () => {
      const res = transitionSession(resumedState, {
        type: 'HARD_CAP_EXCEEDED',
        timestamp: now + 1000,
      });

      expect(res.state.phase).toBe('submitting');
      expect(res.actions).toContainEqual({
        type: 'finalize_and_submit',
        reason: 'hard_cap',
      });
    });

    it('handles new interruption events when resumed', () => {
      const res = transitionSession(resumedState, {
        type: 'AUDIO_FOCUS_CHANGE',
        focusType: 'loss',
        timestamp: now + 1000,
      });

      expect(res.state.phase).toBe('interrupted');
      expect(res.state.interruptionReason).toBe('audio_focus_loss');
    });

    it('ignores unknown event in resumed phase', () => {
      const res = transitionSession(resumedState, {
        type: 'FINALIZE_COMPLETE',
        success: true,
        timestamp: now,
      });
      expect(res.state).toBe(resumedState);
      expect(res.actions).toEqual([]);
    });
  });

  describe('stopped phase transitions', () => {
    it('transitions to submitting when stopped with recoverable audio', () => {
      const stoppedWithAudio: SessionState = {
        ...createInitialSessionState(),
        phase: 'stopped',
        audioChunksCount: 5,
        audioBytesCount: 16000,
        recoverable: true,
      };

      const res = transitionSession(stoppedWithAudio, {
        type: 'USER_STOP',
        timestamp: now,
      });

      expect(res.state.phase).toBe('submitting');
      expect(res.actions).toContainEqual({
        type: 'finalize_and_submit',
        reason: 'user_stop',
      });
    });

    it('transitions to idle when stopped without audio', () => {
      const stoppedEmpty: SessionState = {
        ...createInitialSessionState(),
        phase: 'stopped',
      };

      const res = transitionSession(stoppedEmpty, {
        type: 'USER_STOP',
        timestamp: now,
      });

      expect(res.state.phase).toBe('idle');
      expect(res.actions).toContainEqual({ type: 'discard_empty_session' });
    });

    it('ignores non-stop events while stopped', () => {
      const stoppedWithAudio: SessionState = {
        ...createInitialSessionState(),
        phase: 'stopped',
        audioChunksCount: 5,
        audioBytesCount: 16000,
        recoverable: true,
      };

      const res = transitionSession(stoppedWithAudio, {
        type: 'AUDIO_CHUNK',
        bytes: 1024,
        timestamp: now,
      });

      expect(res).toEqual({ state: stoppedWithAudio, actions: [] });
    });
  });

  describe('submitting phase and fail-safe parked state', () => {
    const submittingState: SessionState = {
      ...createInitialSessionState(),
      phase: 'submitting',
      audioChunksCount: 5,
      audioBytesCount: 16000,
      recoverable: true,
    };

    it('resets to clean idle state when FINALIZE_COMPLETE succeeds', () => {
      const res = transitionSession(submittingState, {
        type: 'FINALIZE_COMPLETE',
        success: true,
        timestamp: now,
      });

      expect(res.state.phase).toBe('idle');
      expect(res.actions).toEqual([{ type: 'notify_state_change', state: createInitialSessionState() }]);
    });

    it('parks take for fail-safe recovery when FINALIZE_COMPLETE fails', () => {
      const res = transitionSession(submittingState, {
        type: 'FINALIZE_COMPLETE',
        success: false,
        error: 'Network timeout writing WAV',
        timestamp: now,
      });

      expect(res.state.phase).toBe('parked');
      expect(res.state.error).toBe('Network timeout writing WAV');
      expect(res.actions).toEqual([
        { type: 'park_recoverable_take', error: 'Network timeout writing WAV' },
        { type: 'notify_state_change', state: res.state },
      ]);
    });

    it('uses fallback error message when error is omitted on failed finalize', () => {
      const res = transitionSession(submittingState, {
        type: 'FINALIZE_COMPLETE',
        success: false,
        timestamp: now,
      });

      expect(res.state.phase).toBe('parked');
      expect(res.state.error).toBe('Failed to finalize recording');
    });

    it('ignores other events while submitting', () => {
      const res = transitionSession(submittingState, {
        type: 'AUDIO_CHUNK',
        bytes: 1024,
        timestamp: now,
      });

      expect(res.state).toBe(submittingState);
      expect(res.actions).toEqual([]);
    });

    it('parked state ignores events until RESET', () => {
      const parkedState: SessionState = {
        ...submittingState,
        phase: 'parked',
        error: 'Failed to finalize',
      };

      const res = transitionSession(parkedState, {
        type: 'USER_STOP',
        timestamp: now,
      });

      expect(res.state).toBe(parkedState);
      expect(res.actions).toEqual([]);

      const resetRes = transitionSession(parkedState, {
        type: 'RESET',
        timestamp: now,
      });
      expect(resetRes.state.phase).toBe('idle');
    });
  });

  describe('Decision 002 invariant', () => {
    it('contains no live or partial transcript properties in session state', () => {
      const state = createInitialSessionState();
      const record = state as unknown as Record<string, unknown>;
      expect(record.partialTranscript).toBeUndefined();
      expect(record.liveTranscript).toBeUndefined();
      expect(record.transcript).toBeUndefined();
    });
  });
});
