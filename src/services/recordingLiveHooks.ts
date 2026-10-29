import { AppState, Platform, type AppStateStatus } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from './sentry';
import {
  isDisplayInteractive,
  requestRecordingFocus,
  subscribeAudioFocusChange,
} from './audioFocus';
import type { AutoStopReason } from './recordingFlowMessages';
import type { LiveTakeCallbacks, RecordingState } from './recording';
import {
  RECORDING_MAX_DURATION_SEC,
  classifyRecordingDuration,
  appStateAutoStopAction,
  appStateAutoStopGraceMs,
  audioFocusStopAction,
  focusStopReason,
  liveTakeDeadline,
} from './recordingTakeLifecycle';

/** The recording lifecycle policy selected at take start. */
export type TakeMode = 'normal' | 'eyes-closed';

export interface LiveHookDeps {
  mode: TakeMode;
  isLiveCapture: () => boolean;
  onStateChange: (state: Partial<RecordingState>) => void;
  safeNotify: (
    onStateChange: (state: Partial<RecordingState>) => void,
    state: Partial<RecordingState>,
  ) => void;
  /** Always both present: recording.ts forwards them through the take's swappable UI box. */
  callbacks: LiveTakeCallbacks;
  triggerAutoStop: (reason: AutoStopReason) => void;
  /** Re-reads the take's elapsed seconds from the wall clock and returns them. */
  refreshDuration: () => number;
  /** Wall-clock time the take went live. */
  getTakeStartedAt: () => number;
  /** When the app left while this take was live (Android's grace window), or null. */
  getDeparture: () => { readonly at: number } | null;
  /**
   * Record that the app left now, and where the capture had reached, to cut the take there.
   * At a commit after the app left, "now" is the commit: nothing before it was live (GOO-747).
   */
  markDeparture: () => void;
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
      deps.triggerAutoStop(focusStopReason(type, deps.getDeparture() !== null));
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

/**
 * Refresh the shown duration, fire the soft-warn callback, and auto-stop at the hard cap.
 * The duration is read from the wall clock, so a tick that Android delayed (JS timers pause
 * while the app is away) still shows the real elapsed time.
 */
export function startDurationTimer(deps: LiveHookDeps): ReturnType<typeof setInterval> {
  return setInterval(() => {
    const duration = deps.refreshDuration();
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

/**
 * Auto-stop on background, with a grace window on Android for dialogs that pause the
 * Activity without the user leaving (GOO-482).
 *
 * Android pauses JS timers for the same `onHostPause` that reports 'background', so the
 * armed timer below cannot end a take while the app is away (GOO-742). It stays as the
 * backstop for when timers do run (a headless task can un-pause them). What actually ends
 * the take: {@link enforceLiveDeadlines} on the next PCM chunk once the window has passed,
 * the 'silenced' focus event, or, if neither ran, this listener on the return to 'active'.
 * Whichever ends it, the take is cut where the app left.
 */
export function subscribeAppStateAutoStop(deps: LiveHookDeps): { remove: () => void } {
  return AppState.addEventListener('change', (next) => applyAppState(deps, next));
}

/**
 * Apply the app state at the commit, as the listener would have had it been installed: the
 * take went live after start() resolved, so leaving the app while it started raised no event
 * here. The comparison is with the start's baseline (recordingTakeLifecycle's `startAppStateBaseline`): the
 * state at the tap, so a departure at any point of the start counts, unless the app was still
 * coming back from the permission prompt (GOO-747).
 */
export function syncAppStateAtCommit(deps: LiveHookDeps): void {
  const now = (AppState.currentState as AppStateStatus);
  if (now !== deps.getAppStateLast()) applyAppState(deps, now);
}

function applyAppState(deps: LiveHookDeps, next: AppStateStatus): void {
  const autoStopGraceMs = appStateAutoStopGraceMs(Platform.OS);
  const prev = deps.getAppStateLast();
  deps.setAppStateLast(next);
  // Android reports screen-off as background, but the same event also covers
  // leaving the app. Keep screen-off alive; normal AppState policy handles an
  // app switch when the display is still interactive.
  if (Platform.OS === 'android' && deps.mode === 'eyes-closed' && !isDisplayInteractive()) return;
  const departure = deps.getDeparture();
  const action = appStateAutoStopAction(
    prev,
    next,
    deps.isLiveCapture(),
    deps.getArmedAutoStopTimer() !== null,
    autoStopGraceMs,
    departure ? Date.now() - departure.at : 0,
  );
  if (action === 'cancel') {
    deps.clearArmedAutoStop();
    addAppBreadcrumb('recording', 'Recording kept through brief pause', {
      durationSec: deps.refreshDuration(),
    });
  } else if (action === 'stop') {
    deps.triggerAutoStop('backgrounded');
  } else if (action === 'arm') {
    deps.markDeparture();
    deps.setArmedAutoStopTimer(setTimeout(() => {
      deps.setArmedAutoStopTimer(null);
      // Re-check: a manual stop or a newer take may have torn this down
      // (both clear the timer, but the callback can already be queued).
      if (deps.isLiveCapture()) {
        deps.triggerAutoStop('backgrounded');
      }
    }, autoStopGraceMs));
  }
}

/**
 * Run on every PCM chunk of the live take: end it once it has been away for the whole
 * grace window, or has reached the duration cap, by the wall clock. The stream keeps
 * delivering while Android has JS timers paused, so this is what keeps both limits
 * enforced, and the mic from running on, while the app is away or an Eyes-closed take's
 * screen is off (GOO-742).
 */
export function enforceLiveDeadlines(deps: LiveHookDeps): void {
  const departure = deps.getDeparture();
  const deadline = liveTakeDeadline(
    Date.now(),
    deps.getTakeStartedAt(),
    departure ? departure.at : null,
    appStateAutoStopGraceMs(Platform.OS),
  );
  if (deadline === 'departed') deps.triggerAutoStop('backgrounded');
  else if (deadline === 'capped') deps.triggerAutoStop('capped');
}
