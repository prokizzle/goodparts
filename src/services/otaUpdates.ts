// Over-the-air (OTA) update handling via expo-updates.
//
// Policy: fetch silently in the background; the new bundle is applied on the
// next cold start. We never call reloadAsync mid-session — this is a
// journaling app, and an unexpected reload could interrupt an active
// recording or lose an in-progress entry.
//
// The native module already checks on every cold start (app.json sets only an
// update `url`, so checkOnLaunch is ALWAYS), so JS checks only on a return to
// the foreground. Failures from both reach Sentry through the native state
// machine; see otaFailureReport.ts (GOO-533).
import * as Sentry from '@sentry/react-native';
import * as Updates from 'expo-updates';
import { AppState } from 'react-native';
import { loadExpoNetwork } from './expoNetwork';
import { isOnline } from './network';
import { buildOtaFailureCapture, createOtaFailureTracker } from './otaFailureReport';
import type { OtaBuildInfo, OtaErrorContext, OtaFailure } from './otaFailureReport';
import { addAppBreadcrumb } from './sentry';

export const UPDATE_CHECK_INTERVAL_MS = 15 * 60 * 1000; // 15 minutes

export type OTACheckResult = 'disabled' | 'throttled' | 'no-update' | 'fetched' | 'error';

/**
 * Updates are disabled in dev (Metro serves the bundle) and in builds without
 * an update URL (e.g. simulator preview builds). `isDev` is a parameter
 * because babel inlines the `__DEV__` global at compile time, which would
 * make the production path untestable.
 */
export function isOTAEnabled(isDev: boolean = __DEV__): boolean {
  return !isDev && Updates.isEnabled;
}

export function shouldThrottleCheck(
  lastCheckAt: number | null,
  now: number,
  intervalMs: number = UPDATE_CHECK_INTERVAL_MS,
): boolean {
  if (lastCheckAt === null) return false;
  const elapsed = now - lastCheckAt;
  // A backwards clock jump (NTP correction, manual change) would make the
  // delta negative and throttle checks until real time caught up — treat it
  // as "interval elapsed" instead so OTA checks are never locked out.
  if (elapsed < 0) return false;
  return elapsed < intervalMs;
}

/**
 * Check for an OTA update and download it if one is available.
 * Errors (offline, server unreachable) never reach the caller — the app
 * simply keeps running the current bundle. The native state machine records
 * the failure, and startOtaMonitoring reports it; the breadcrumb here keeps
 * JS-level rejections that never reach that machine on the trail.
 */
export async function checkAndFetchUpdate(isDev: boolean = __DEV__): Promise<OTACheckResult> {
  if (!isOTAEnabled(isDev)) return 'disabled';
  try {
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) return 'no-update';
    await Updates.fetchUpdateAsync();
    return 'fetched';
  } catch (e) {
    addAppBreadcrumb('ota', 'OTA check or fetch failed', { error: e instanceof Error ? e.message : String(e) }, 'warning');
    return 'error';
  }
}

export interface UpdateCheckRunner {
  run(now?: number): Promise<OTACheckResult>;
}

/**
 * Wraps checkAndFetchUpdate with throttling so repeated foreground events
 * don't hammer the update server. The timestamp is captured once per run and
 * used for both the throttle decision and the last-check bookkeeping.
 */
export function createUpdateCheckRunner(
  intervalMs: number = UPDATE_CHECK_INTERVAL_MS,
  isDev: boolean = __DEV__,
): UpdateCheckRunner {
  let lastCheckAt: number | null = null;
  return {
    async run(now: number = Date.now()): Promise<OTACheckResult> {
      if (shouldThrottleCheck(lastCheckAt, now, intervalMs)) return 'throttled';
      lastCheckAt = now;
      return checkAndFetchUpdate(isDev);
    },
  };
}

/** Set by the first startOtaMonitoring in this process, whose cold start the native launch check covered. */
let startedInProcess = false;

/**
 * False only when the device is known to be offline. Unknown counts as online, so an outage
 * of the update server is never mistaken for a phone without signal.
 */
async function isDeviceOnline(): Promise<boolean> {
  try {
    const network = loadExpoNetwork();
    return network ? isOnline(await network.getNetworkStateAsync()) : true;
  } catch {
    return true;
  }
}

/**
 * A new failure becomes an event only while the device is online. An offline phone failing to
 * reach the update server is expected, and every offline cold start would otherwise send one.
 */
async function reportNewFailure(failure: OtaFailure, build: OtaBuildInfo): Promise<void> {
  if (await isDeviceOnline()) {
    const { message, context } = buildOtaFailureCapture(failure, build);
    Sentry.captureMessage(message, context);
    return;
  }
  addAppBreadcrumb('ota', 'OTA update failed while offline', { phase: failure.phase, error: failure.message }, 'warning');
}

/**
 * Runs for the life of the root layout: checks when the app returns to the
 * foreground (throttled), and reports update failures from the native launch
 * check and from those foreground checks alike. Returns the cleanup.
 *
 * The first start in a process does not check: the native launch check has
 * just done one, and a JS check racing it only repeats the request. A later
 * start is the root layout remounting in a process that is still alive
 * (Android 7-11 relaunched after Back, or an activity recreated by a locale or
 * font-size change), where nothing has checked, so it checks right away.
 */
export function startOtaMonitoring(isDev: boolean = __DEV__): () => void {
  if (!isOTAEnabled(isDev)) return () => {};

  const runner = createUpdateCheckRunner(UPDATE_CHECK_INTERVAL_MS, isDev);
  if (startedInProcess) void runner.run();
  startedInProcess = true;

  const appStateSub = AppState.addEventListener('change', (state) => {
    if (state === 'active') void runner.run();
  });

  const build: OtaBuildInfo = {
    channel: Updates.channel,
    runtimeVersion: Updates.runtimeVersion,
    updateId: Updates.updateId,
  };
  const track = createOtaFailureTracker();
  const onContext = (context: OtaErrorContext) => {
    const { appeared, reworded } = track(context);
    for (const failure of appeared) void reportNewFailure(failure, build);
    for (const failure of reworded) {
      addAppBreadcrumb('ota', 'OTA update failure reworded', { phase: failure.phase, error: failure.message }, 'warning');
    }
  };
  // A launch check that failed before this listener attached is already on the context.
  onContext(Updates.latestContext);
  const stateSub = Updates.addUpdatesStateChangeListener((event) => onContext(event.context));

  return () => {
    appStateSub.remove();
    stateSub.remove();
  };
}
