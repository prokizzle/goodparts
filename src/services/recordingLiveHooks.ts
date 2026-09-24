import { AppState, Platform, type AppStateStatus } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from './sentry';
import {
  isDisplayInteractive,
  requestRecordingFocus,
  subscribeAudioFocusChange,
} from './audioFocus';
import type { AutoStopReason } from './recordingFlowMessages';
import type { RecordingState, StartRecordingCallbacks } from './recording';
import type { TakeMode } from './eyesClosedSession';
import {
  RECORDING_MAX_DURATION_SEC,
  classifyRecordingDuration,
  appStateAutoStopAction,
  appStateAutoStopGraceMs,
  audioFocusStopAction,
} from './recordingUtils';

export interface LiveHookDeps {
  mode: TakeMode;
  isLiveCapture: () => boolean;
  onStateChange: (state: Partial<RecordingState>) => void;
  safeNotify: (
    onStateChange: (state: Partial<RecordingState>) => void,
    state: Partial<RecordingState>,
  ) => void;
  /** Always both present: recording.ts forwards them through the take's swappable UI box. */
  callbacks: Required<StartRecordingCallbacks>;
  triggerAutoStop: (reason: AutoStopReason) => void;
  bumpDuration: () => number;
  getDuration: () => number;
  getWarnFired: () => boolean;
  setWarnFired: (fired: boolean) => void;
  getAppStateLast: () => AppStateStatus;
  setAppStateLast: (state: AppStateStatus) => void;
  clearArmedAutoStop: () => void;
  getArmedAutoStopTimer: () => ReturnType<typeof setTimeout> | null;
  setArmedAutoStopTimer: (timer: ReturnType<typeof setTimeout> | null) => void;
  latchFocusInterrupt: (type: string) => void;
}

/** GOO-500: take transient audio focus and subscribe to focus-loss auto-stop. */
export function wireAudioFocus(deps: LiveHookDeps): () => void {
  const focusOutcome = requestRecordingFocus();
  if (focusOutcome === 'denied') {
    addAppBreadcrumb('recording', 'Transient audio focus denied', undefined, 'warning');
  }
  return subscribeAudioFocusChange((type) => {
    if (audioFocusStopAction(type) !== 'stop') return;
    if (deps.isLiveCapture()) {
      addAppBreadcrumb('recording', 'Recording interrupted by audio focus loss', { type });
      deps.triggerAutoStop('interrupted');
    } else {
      // `capture` is committed only after start() resolves, and the native
      // 'silenced' event is edge-triggered — it never re-fires. Dropping an
      // event in that window would leave a mid-call take recording HAL
      // silence to the cap, so LATCH it and apply it the moment the take
      // goes live below. Teardown paths clear the latch.
      deps.latchFocusInterrupt(type);
    }
  });
}

/** Tick duration, fire soft-warn callback, and auto-stop at the hard cap. */
export function startDurationTimer(deps: LiveHookDeps): ReturnType<typeof setInterval> {
  return setInterval(() => {
    const duration = deps.bumpDuration();
    deps.safeNotify(deps.onStateChange, { duration });

    const phase = classifyRecordingDuration(duration);
    if (phase === 'warning' && !deps.getWarnFired()) {
      deps.setWarnFired(true);
      try {
        deps.callbacks.onApproachingLimit(RECORDING_MAX_DURATION_SEC - duration);
      } catch (e) {
        Sentry.captureException(e, { tags: { flow: 'approachingLimitCallback' } });
      }
    } else if (phase === 'capped') {
      deps.triggerAutoStop('capped');
    }
  }, 1000);
}

/** Auto-stop on background with a grace window for transient pauses (GOO-482). */
export function subscribeAppStateAutoStop(deps: LiveHookDeps): { remove: () => void } {
  const autoStopGraceMs = appStateAutoStopGraceMs(Platform.OS);
  return AppState.addEventListener('change', (next) => {
    const prev = deps.getAppStateLast();
    deps.setAppStateLast(next);
    // Android reports screen-off as background, but the same event also covers
    // leaving the app. Keep screen-off alive; normal AppState policy handles an
    // app switch when the display is still interactive.
    if (Platform.OS === 'android' && deps.mode === 'eyes-closed' && !isDisplayInteractive()) return;
    const action = appStateAutoStopAction(
      prev,
      next,
      deps.isLiveCapture(),
      deps.getArmedAutoStopTimer() !== null,
      autoStopGraceMs,
    );
    if (action === 'cancel') {
      deps.clearArmedAutoStop();
      addAppBreadcrumb('recording', 'Recording kept through brief pause', {
        durationSec: deps.getDuration(),
      });
    } else if (action === 'stop') {
      deps.triggerAutoStop('backgrounded');
    } else if (action === 'arm') {
      deps.setArmedAutoStopTimer(setTimeout(() => {
        deps.setArmedAutoStopTimer(null);
        // Re-check: a manual stop or a newer take may have torn this down
        // (both clear the timer, but the callback can already be queued).
        if (deps.isLiveCapture()) {
          deps.triggerAutoStop('backgrounded');
        }
      }, autoStopGraceMs));
    }
  });
}
