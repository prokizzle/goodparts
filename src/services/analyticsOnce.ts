/**
 * Per-install once-flags for funnel moments (GOO-776). A flag records that the product moment
 * happened, whether or not analytics consent was given then: otherwise someone who consents later
 * would have a later session reported as their first.
 *
 * A claim reads the flag and writes it. Two claims for the same key at once (a double tap) share
 * the first one's answer, so exactly one of them wins. A storage failure claims nothing: a moment
 * is missed rather than counted twice.
 */

export const ANALYTICS_ONCE_KEYS = ['onboarding_completed', 'first_session_started', 'first_session_completed'] as const;
export type AnalyticsOnceKey = (typeof ANALYTICS_ONCE_KEYS)[number];

const STORAGE_PREFIX = 'goodparts:analytics-once:';

/**
 * Required when used, inside the callers' try: a storage module that fails to load (a test
 * environment with no native module) is one more storage failure, never a crash at import.
 */
function storage(): typeof import('@react-native-async-storage/async-storage').default {
  return (require('@react-native-async-storage/async-storage') as typeof import('@react-native-async-storage/async-storage')).default;
}

function storageKey(key: AnalyticsOnceKey): string {
  return `${STORAGE_PREFIX}${key}`;
}

let inFlight: ReadonlyMap<AnalyticsOnceKey, Promise<boolean>> = new Map();

async function claim(key: AnalyticsOnceKey, value: string): Promise<boolean> {
  try {
    const store = storage();
    if ((await store.getItem(storageKey(key))) !== null) return false;
    await store.setItem(storageKey(key), value);
    return true;
  } catch {
    return false;
  }
}

/**
 * Sets `key` to `value` if it was never set on this install. Resolves true for the one call that
 * set it, false for every other (already set, a concurrent claim, or storage failed). Never rejects.
 */
export function claimAnalyticsOnce(key: AnalyticsOnceKey, value = 'true'): Promise<boolean> {
  if (inFlight.has(key)) return Promise.resolve(false);
  const pending = claim(key, value).finally(() => {
    const next = new Map(inFlight);
    next.delete(key);
    inFlight = next;
  });
  inFlight = new Map([...inFlight, [key, pending]]);
  return pending;
}

/** The value `key` was claimed with, or null if unclaimed or unreadable. Never rejects. */
export async function readAnalyticsOnce(key: AnalyticsOnceKey): Promise<string | null> {
  try {
    return await storage().getItem(storageKey(key));
  } catch {
    return null;
  }
}
