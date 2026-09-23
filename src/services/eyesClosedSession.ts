import type { AudioFocusChangeType, AppStateLike } from './recordingUtils';

/**
 * Mode of the recording take.
 * - 'normal': Standard take. Screen keep-awake held, backgrounding/inactive auto-stops immediately (Decision 013).
 * - 'eyes-closed': Focus take. Screen-off and lock survive without forcing terminal stop; brief vs intentional leave policy.
 */
export type TakeMode = 'normal' | 'eyes-closed';

/**
 * Lifecycle phases for an Eyes-closed recording session.
 *
 * Sequence: idle → recording → interrupted → resumed → stopped → submitting → idle (or parked on error)
 */
export type SessionPhase =
  | 'idle'
  | 'recording'
  | 'interrupted'
  | 'resumed'
  | 'stopped'
  | 'submitting'
  | 'parked';

/** Reason why a recording was interrupted. */
export type InterruptionReason =
  | 'audio_focus_loss'
  | 'app_background'
  | 'system_silenced'
  | 'screen_lock'
  | 'external_dialog';

/**
 * Immutable session state representation.
 * Invariant (Decision 002): Contains NO partial or live transcript fields.
 */
export interface SessionState {
  readonly phase: SessionPhase;
  readonly mode: TakeMode;
  readonly durationSec: number;
  readonly audioChunksCount: number;
  readonly audioBytesCount: number;
  readonly interruptionReason: InterruptionReason | null;
  readonly interruptionStartedAt: number | null;
  readonly leaveArmedAt: number | null;
  readonly recoverable: boolean;
  readonly error: string | null;
}

/** Side-effect directives emitted by the deterministic state machine. */
export type SessionAction =
  | { readonly type: 'start_audio_capture' }
  | { readonly type: 'stop_audio_capture' }
  | { readonly type: 'hold_screen_awake' }
  | { readonly type: 'release_screen_awake' }
  | { readonly type: 'arm_leave_timer'; readonly timeoutMs: number }
  | { readonly type: 'cancel_leave_timer' }
  | {
      readonly type: 'finalize_and_submit';
      readonly reason: 'user_stop' | 'hard_cap' | 'intentional_leave' | 'failed_restore';
    }
  | { readonly type: 'park_recoverable_take'; readonly error: string }
  | { readonly type: 'discard_empty_session' }
  | { readonly type: 'notify_state_change'; readonly state: SessionState };

/** Events consumed by the state machine. */
export type SessionEvent =
  | { readonly type: 'START'; readonly mode: TakeMode; readonly timestamp: number }
  | { readonly type: 'AUDIO_CHUNK'; readonly bytes: number; readonly timestamp: number }
  | { readonly type: 'TICK_DURATION'; readonly durationSec: number; readonly timestamp: number }
  | {
      readonly type: 'APP_STATE_CHANGE';
      readonly previous: AppStateLike;
      readonly current: AppStateLike;
      readonly timestamp: number;
      readonly isScreenLock?: boolean;
    }
  | { readonly type: 'AUDIO_FOCUS_CHANGE'; readonly focusType: AudioFocusChangeType; readonly timestamp: number }
  | { readonly type: 'SCREEN_LOCK'; readonly locked: boolean; readonly timestamp: number }
  | { readonly type: 'INTERRUPTION_BEGIN'; readonly reason: InterruptionReason; readonly timestamp: number }
  | { readonly type: 'INTERRUPTION_END'; readonly timestamp: number }
  | { readonly type: 'RESUME_ATTEMPT'; readonly success: boolean; readonly error?: string; readonly timestamp: number }
  | { readonly type: 'LEAVE_TIMEOUT_EXPIRED'; readonly timestamp: number }
  | { readonly type: 'HARD_CAP_EXCEEDED'; readonly timestamp: number }
  | { readonly type: 'USER_STOP'; readonly timestamp: number }
  | { readonly type: 'FINALIZE_COMPLETE'; readonly success: boolean; readonly error?: string; readonly timestamp: number }
  | { readonly type: 'RESET'; readonly timestamp: number };

/** Configuration options for timing and policy thresholds. */
export interface SessionConfig {
  /** Grace window for transient dialogs / audio interrupts (e.g. 1500 ms). */
  readonly briefInterruptionGraceMs: number;
  /** Timeout after which persistent backgrounding is classified as intentional leave (e.g. 30 000 ms). */
  readonly intentionalLeaveTimeoutMs: number;
  /** Hard cap duration in seconds (defaults to 1800 s = 30 min). */
  readonly maxDurationSec: number;
}

export const DEFAULT_SESSION_CONFIG: SessionConfig = {
  briefInterruptionGraceMs: 1500,
  intentionalLeaveTimeoutMs: 30_000,
  maxDurationSec: 1800,
};

/** Create a clean initial idle session state. */
export function createInitialSessionState(): SessionState {
  return {
    phase: 'idle',
    mode: 'normal',
    durationSec: 0,
    audioChunksCount: 0,
    audioBytesCount: 0,
    interruptionReason: null,
    interruptionStartedAt: null,
    leaveArmedAt: null,
    recoverable: false,
    error: null,
  };
}

/** Whether the session phase represents an active recording flow. */
export function isSessionActive(phase: SessionPhase): boolean {
  return phase === 'recording' || phase === 'interrupted' || phase === 'resumed';
}

/** Whether a take mode permits the screen to turn off / lock without terminal auto-stop. */
export function canSurviveScreenOff(mode: TakeMode): boolean {
  return mode === 'eyes-closed';
}

/** Whether a state has captured audio that must be preserved under the fail-safe invariant. */
export function isRecoverableTake(state: SessionState): boolean {
  return state.recoverable && state.audioChunksCount > 0 && state.audioBytesCount > 0;
}

/**
 * Pure transition function for the recording session state machine.
 *
 * Guaranteed properties:
 * 1. Deterministic transitions with no native or async side-effects.
 * 2. In Eyes-closed mode, screen-off / lock does NOT force a terminal stop.
 * 3. Fail-safe invariant: A failed restore NEVER deletes a recoverable in-progress take.
 * 4. Decision 002: Zero live/partial transcript events in the state model.
 */
export function transitionSession(
  state: SessionState,
  event: SessionEvent,
  config: SessionConfig = DEFAULT_SESSION_CONFIG
): { state: SessionState; actions: SessionAction[] } {
  if (event.type === 'RESET') {
    const nextState = createInitialSessionState();
    return {
      state: nextState,
      actions: [{ type: 'notify_state_change', state: nextState }],
    };
  }

  switch (state.phase) {
    case 'idle':
      return handleIdleState(state, event);

    case 'recording':
      return handleRecordingState(state, event, config);

    case 'interrupted':
      return handleInterruptedState(state, event, config);

    case 'resumed':
      return handleResumedState(state, event, config);

    case 'stopped':
      return handleStoppedState(state, event, config);

    case 'submitting':
      return handleSubmittingState(state, event);

    case 'parked':
      // Parked is a terminal fail-safe state until RESET
      return { state, actions: [] };

    /* istanbul ignore next */
    default:
      return { state, actions: [] };
  }
}

// ---------------------------------------------------------------------------
// Phase handlers
// ---------------------------------------------------------------------------

function handleIdleState(
  state: SessionState,
  event: SessionEvent
): { state: SessionState; actions: SessionAction[] } {
  if (event.type === 'START') {
    const nextState: SessionState = {
      ...createInitialSessionState(),
      phase: 'recording',
      mode: event.mode,
    };

    const actions: SessionAction[] = [{ type: 'start_audio_capture' }];
    if (event.mode === 'normal') {
      actions.push({ type: 'hold_screen_awake' });
    } else {
      // In Eyes-closed mode, allow screen to sleep / lock
      actions.push({ type: 'release_screen_awake' });
    }
    actions.push({ type: 'notify_state_change', state: nextState });

    return { state: nextState, actions };
  }

  return { state, actions: [] };
}

function handleRecordingState(
  state: SessionState,
  event: SessionEvent,
  config: SessionConfig
): { state: SessionState; actions: SessionAction[] } {
  switch (event.type) {
    case 'AUDIO_CHUNK': {
      return { state: withAudioChunk(state, event.bytes), actions: [] };
    }

    case 'TICK_DURATION': {
      if (event.durationSec >= config.maxDurationSec) {
        return transitionToSubmitting(state, 'hard_cap', event.durationSec, config);
      }
      return {
        state: { ...state, durationSec: Math.max(0, event.durationSec) },
        actions: [],
      };
    }

    case 'HARD_CAP_EXCEEDED': {
      return transitionToSubmitting(state, 'hard_cap', state.durationSec, config);
    }

    case 'USER_STOP': {
      return handleUserStop(state, config);
    }

    case 'SCREEN_LOCK': {
      if (event.locked) {
        if (state.mode === 'eyes-closed') {
          // In Eyes-closed mode, screen lock is permitted; stay in recording
          return {
            state,
            actions: [{ type: 'release_screen_awake' }],
          };
        }
        // In normal mode, screen lock is an interruption
        return transitionToInterrupted(state, 'screen_lock', event.timestamp, config.briefInterruptionGraceMs);
      }
      return { state, actions: [] };
    }

    case 'APP_STATE_CHANGE': {
      if (event.current === event.previous) {
        return { state, actions: [] };
      }

      if (event.current === 'background' || event.current === 'inactive') {
        if (state.mode === 'eyes-closed') {
          if (event.isScreenLock) {
            // Screen lock in Eyes-closed mode does not interrupt recording
            return {
              state,
              actions: [{ type: 'release_screen_awake' }],
            };
          }
          // Backgrounding without screen lock (e.g. app switcher / leave): arm intentional leave timer
          return transitionToInterrupted(
            state,
            'app_background',
            event.timestamp,
            config.intentionalLeaveTimeoutMs
          );
        }

        // In normal mode, backgrounding triggers auto-stop or brief dialog grace
        if (config.briefInterruptionGraceMs > 0) {
          return transitionToInterrupted(
            state,
            'app_background',
            event.timestamp,
            config.briefInterruptionGraceMs
          );
        }

        // Zero grace on normal mode: terminal submit
        return transitionToSubmitting(state, 'intentional_leave', undefined, config);
      }

      return { state, actions: [] };
    }

    case 'AUDIO_FOCUS_CHANGE': {
      if (
        event.focusType === 'loss' ||
        event.focusType === 'transient-loss' ||
        event.focusType === 'silenced'
      ) {
        const reason: InterruptionReason =
          event.focusType === 'silenced' ? 'system_silenced' : 'audio_focus_loss';
        return transitionToInterrupted(state, reason, event.timestamp, config.briefInterruptionGraceMs);
      }
      return { state, actions: [] };
    }

    case 'INTERRUPTION_BEGIN': {
      return transitionToInterrupted(state, event.reason, event.timestamp, config.briefInterruptionGraceMs);
    }

    default:
      return { state, actions: [] };
  }
}

function handleInterruptedState(
  state: SessionState,
  event: SessionEvent,
  config: SessionConfig
): { state: SessionState; actions: SessionAction[] } {
  switch (event.type) {
    case 'AUDIO_CHUNK': {
      // Audio received during interruption (e.g. before hardware stream unmounted) is preserved
      return { state: withAudioChunk(state, event.bytes), actions: [] };
    }

    case 'APP_STATE_CHANGE': {
      if (event.current === event.previous) return { state, actions: [] };

      if (event.current === 'active') {
        // Returned to active before leave timeout expired: resume!
        return transitionToResumed(state);
      }
      return { state, actions: [] };
    }

    case 'AUDIO_FOCUS_CHANGE': {
      if (event.focusType === 'gain') {
        // Audio focus returned: resume!
        return transitionToResumed(state);
      }
      return { state, actions: [] };
    }

    case 'INTERRUPTION_END': {
      return transitionToResumed(state);
    }

    case 'RESUME_ATTEMPT': {
      if (event.success) {
        return transitionToResumed(state);
      }

      // FAIL-SAFE INVARIANT: A failed restore NEVER deletes a recoverable in-progress take!
      if (isRecoverableTake(state)) {
        const nextState: SessionState = {
          ...state,
          phase: 'submitting',
          error: event.error ?? 'Failed to restore recording session',
        };
        return {
          state: nextState,
          actions: [
            { type: 'cancel_leave_timer' },
            { type: 'stop_audio_capture' },
            { type: 'finalize_and_submit', reason: 'failed_restore' },
            { type: 'notify_state_change', state: nextState },
          ],
        };
      }

      // Empty take with failed restore resets to idle
      const idleState: SessionState = {
        ...createInitialSessionState(),
        error: event.error ?? 'Failed to restore recording session',
      };
      return {
        state: idleState,
        actions: [
          { type: 'cancel_leave_timer' },
          { type: 'stop_audio_capture' },
          { type: 'discard_empty_session' },
          { type: 'notify_state_change', state: idleState },
        ],
      };
    }

    case 'LEAVE_TIMEOUT_EXPIRED': {
      // Intentional leave confirmed
      if (isRecoverableTake(state)) {
        return transitionToSubmitting(state, 'intentional_leave', undefined, config);
      }
      const idleState = createInitialSessionState();
      return {
        state: idleState,
        actions: [
          { type: 'stop_audio_capture' },
          { type: 'discard_empty_session' },
          { type: 'notify_state_change', state: idleState },
        ],
      };
    }

    case 'USER_STOP': {
      return handleUserStop(state, config);
    }

    default:
      return { state, actions: [] };
  }
}

function handleResumedState(
  state: SessionState,
  event: SessionEvent,
  config: SessionConfig
): { state: SessionState; actions: SessionAction[] } {
  // Resumed immediately transitions back to recording on audio flow or duration tick
  if (event.type === 'AUDIO_CHUNK' || event.type === 'TICK_DURATION') {
    return continueRecordingFromResumed(state, event, config, true);
  }

  if (event.type === 'USER_STOP') {
    return handleUserStop(state, config);
  }

  if (event.type === 'HARD_CAP_EXCEEDED') {
    return transitionToSubmitting(state, 'hard_cap', state.durationSec, config);
  }

  if (
    event.type === 'INTERRUPTION_BEGIN' ||
    event.type === 'AUDIO_FOCUS_CHANGE' ||
    event.type === 'APP_STATE_CHANGE' ||
    event.type === 'SCREEN_LOCK'
  ) {
    // Treat as interruption from active
    return continueRecordingFromResumed(state, event, config, false);
  }

  return { state, actions: [] };
}

/**
 * A resumed session delegates its next recording event to the active-state rules.
 * Audio and ticks visibly leave `resumed`; interruption events already notify when
 * they cause a state change, so only the former need the extra notification.
 */
function continueRecordingFromResumed(
  state: SessionState,
  event: SessionEvent,
  config: SessionConfig,
  notifyWhenUnchanged: boolean
): { state: SessionState; actions: SessionAction[] } {
  const result = handleRecordingState({ ...state, phase: 'recording' }, event, config);
  if (!notifyWhenUnchanged || result.actions.some((action) => action.type === 'notify_state_change')) {
    return result;
  }
  return {
    state: result.state,
    actions: [...result.actions, { type: 'notify_state_change', state: result.state }],
  };
}

function handleStoppedState(
  state: SessionState,
  event: SessionEvent,
  config: SessionConfig
): { state: SessionState; actions: SessionAction[] } {
  if (event.type !== 'USER_STOP') {
    return { state, actions: [] };
  }

  if (isRecoverableTake(state)) {
    return transitionToSubmitting(state, 'user_stop', undefined, config);
  }
  const idleState = createInitialSessionState();
  return {
    state: idleState,
    actions: [
      { type: 'discard_empty_session' },
      { type: 'notify_state_change', state: idleState },
    ],
  };
}

function handleSubmittingState(
  state: SessionState,
  event: SessionEvent
): { state: SessionState; actions: SessionAction[] } {
  if (event.type === 'FINALIZE_COMPLETE') {
    if (event.success) {
      const nextState = createInitialSessionState();
      return {
        state: nextState,
        actions: [{ type: 'notify_state_change', state: nextState }],
      };
    }

    // Submission failed: park the take for recovery (FAIL-SAFE)
    const parkedState: SessionState = {
      ...state,
      phase: 'parked',
      error: event.error ?? 'Failed to finalize recording',
    };
    return {
      state: parkedState,
      actions: [
        { type: 'park_recoverable_take', error: parkedState.error! },
        { type: 'notify_state_change', state: parkedState },
      ],
    };
  }

  return { state, actions: [] };
}

// ---------------------------------------------------------------------------
// Transition helpers
// ---------------------------------------------------------------------------

/** Record an audio callback, keeping the recoverability invariant consistent across phases. */
function withAudioChunk(state: SessionState, bytes: number): SessionState {
  const audioChunksCount = state.audioChunksCount + 1;
  const audioBytesCount = state.audioBytesCount + Math.max(0, bytes);
  return {
    ...state,
    audioChunksCount,
    audioBytesCount,
    recoverable: audioChunksCount > 0 && audioBytesCount > 0,
  };
}

function transitionToInterrupted(
  state: SessionState,
  reason: InterruptionReason,
  timestamp: number,
  leaveTimeoutMs: number
): { state: SessionState; actions: SessionAction[] } {
  const nextState: SessionState = {
    ...state,
    phase: 'interrupted',
    interruptionReason: reason,
    interruptionStartedAt: timestamp,
    leaveArmedAt: timestamp,
  };

  const actions: SessionAction[] = [
    { type: 'arm_leave_timer', timeoutMs: leaveTimeoutMs },
    { type: 'notify_state_change', state: nextState },
  ];

  return { state: nextState, actions };
}

function transitionToResumed(
  state: SessionState
): { state: SessionState; actions: SessionAction[] } {
  const nextState: SessionState = {
    ...state,
    phase: 'resumed',
    interruptionReason: null,
    interruptionStartedAt: null,
    leaveArmedAt: null,
    error: null,
  };

  const actions: SessionAction[] = [
    { type: 'cancel_leave_timer' },
    { type: 'notify_state_change', state: nextState },
  ];

  return { state: nextState, actions };
}

function transitionToSubmitting(
  state: SessionState,
  reason: 'user_stop' | 'hard_cap' | 'intentional_leave' | 'failed_restore',
  overrideDuration: number | undefined,
  config: SessionConfig
): { state: SessionState; actions: SessionAction[] } {
  const nextState: SessionState = {
    ...state,
    phase: 'submitting',
    durationSec:
      overrideDuration !== undefined
        ? Math.min(config.maxDurationSec, Math.max(0, overrideDuration))
        : state.durationSec,
    interruptionReason: null,
    interruptionStartedAt: null,
    leaveArmedAt: null,
  };

  const actions: SessionAction[] = [
    { type: 'cancel_leave_timer' },
    { type: 'stop_audio_capture' },
    { type: 'finalize_and_submit', reason },
    { type: 'notify_state_change', state: nextState },
  ];

  return { state: nextState, actions };
}

function handleUserStop(
  state: SessionState,
  config: SessionConfig
): { state: SessionState; actions: SessionAction[] } {
  if (isRecoverableTake(state)) {
    return transitionToSubmitting(state, 'user_stop', undefined, config);
  }

  // Non-recoverable take (0 audio bytes or chunks): discard cleanly
  const idleState = createInitialSessionState();
  return {
    state: idleState,
    actions: [
      { type: 'cancel_leave_timer' },
      { type: 'stop_audio_capture' },
      { type: 'discard_empty_session' },
      { type: 'notify_state_change', state: idleState },
    ],
  };
}
