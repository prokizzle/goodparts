/**
 * The account's PostHog distinct id: a random `profiles.analytics_id` the server issues, never the
 * journal uid (GOO-867, decision 032).
 *
 * RevenueCat holds the uid together with the web-billing email, so a PostHog dataset keyed by uid
 * would join straight to an email address at a second vendor. The analytics id is random, so the
 * join exists only through our own `profiles` table, and the deletion drain can erase the PostHog
 * person by it after the account is gone.
 *
 * The RPC is pinned to the uid being mapped (`assert_expected_caller`): if a sign-in lands between
 * the request and the answer, the server refuses rather than handing back the NEW account's id to
 * be filed under the old one. Any failure resolves to null, and the caller stays on PostHog's
 * anonymous device id until the next sync.
 */
import { requireSupabaseSession, supabase } from '../supabase/config';
import { withExpectedCaller } from '../supabase/expectedCaller';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const resolved = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();
/**
 * Bumped by every clear. A lookup already in flight when the cache is cleared cannot be
 * cancelled, so it checks this before caching its answer: otherwise it would put the deleted
 * account's mapping straight back.
 */
let cacheEpoch = 0;

async function fetchAnalyticsId(uid: string): Promise<string | null> {
  const epoch = cacheEpoch;
  try {
    const sessionUid = await requireSupabaseSession();
    if (sessionUid !== uid) return null;
    const { data, error } = await withExpectedCaller(supabase.rpc('analytics_identity'), uid);
    if (error || typeof data !== 'string' || !UUID.test(data)) return null;
    const id = data.toLowerCase();
    if (epoch !== cacheEpoch) return null;
    resolved.set(uid, id);
    return id;
  } catch {
    return null;
  }
}

/** The analytics id for `uid`, or null when it cannot be had right now. Never throws. */
export function resolveAnalyticsId(uid: string): Promise<string | null> {
  const known = resolved.get(uid);
  if (known) return Promise.resolve(known);
  const inFlight = pending.get(uid);
  if (inFlight) return inFlight;
  const request: Promise<string | null> = fetchAnalyticsId(uid).finally(() => {
    // Only our own entry: after a clear, a newer lookup for the same uid may own the slot.
    if (pending.get(uid) === request) pending.delete(uid);
  });
  pending.set(uid, request);
  return request;
}

/**
 * Forget every mapping. Called when an account is deleted, so nothing can re-identify the deleted
 * account's analytics id from memory and recreate the PostHog person the drain is about to erase.
 */
export function clearAnalyticsIdentityCache(): void {
  cacheEpoch += 1;
  resolved.clear();
  pending.clear();
}
