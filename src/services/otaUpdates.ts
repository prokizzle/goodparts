// Over-the-air (OTA) update handling via expo-updates.
//
// Policy: fetch silently in the background; the new bundle is applied on the
// next cold start. We never call reloadAsync mid-session — this is a
// journaling app, and an unexpected reload could interrupt an active
// recording or lose an in-progress entry.
import * as Updates from 'expo-updates';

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
 * Errors (offline, server unreachable) are swallowed by design — the app
 * simply keeps running the current bundle.
 */
export async function checkAndFetchUpdate(isDev: boolean = __DEV__): Promise<OTACheckResult> {
  if (!isOTAEnabled(isDev)) return 'disabled';
  try {
    const check = await Updates.checkForUpdateAsync();
    if (!check.isAvailable) return 'no-update';
    await Updates.fetchUpdateAsync();
    return 'fetched';
  } catch {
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
