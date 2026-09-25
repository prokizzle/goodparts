/** Account-level calls: push and Live Activity tokens, the profile, and the merge-claim RPCs. Split out of journal.ts (GOO-743); import from './journal'. */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { fromPostgrestError } from '../utils/errors';

/**
 * Fire the onboarding prompt seed: the backend RPC claims the seed (idempotent
 * via profiles.prompts_seeded_at) and enqueues a job whose worker stage writes a
 * few personalized `reflect` prompts. Fire-and-forget from the caller's side —
 * the seeded prompts surface on a later prompt load; client templating covers the
 * gap meanwhile. The RPC no-ops server-side for already-seeded / returning users.
 */
/**
 * Claim this device's push token for the signed-in user.
 *
 * The RPC derives the owner from `auth.uid()` — the token is the only argument that
 * matters, and a caller cannot register one against somebody else. Keyed on the token
 * server-side, so signing in as a different account on the same install re-points the
 * row rather than leaving one behind that would send this user's completions to the
 * previous one.
 */
export async function registerPushToken(token: string, platform: 'ios' | 'android'): Promise<void> {
  await requireSupabaseSession();
  const { error } = await supabase.rpc('register_push_token', {
    p_token: token,
    p_platform: platform,
  });
  if (error) throw fromPostgrestError(error);
}

/**
 * Claim a Live Activity push token for the signed-in user (GOO-355).
 *
 * Distinct from {@link registerPushToken}, which addresses the DEVICE and lives until
 * uninstall. This addresses one CARD and dies with it, so rows are expected to pile up
 * and be cleaned by the RPC's own age sweep and by the worker pruning what APNs rejects.
 *
 * Like the device token, the owner comes from `auth.uid()` — there is nothing here a
 * caller could point at that is not already theirs.
 */
export async function registerLiveActivityToken(token: string): Promise<void> {
  await requireSupabaseSession();
  const { error } = await supabase.rpc('register_live_activity_token', { p_token: token });
  if (error) throw fromPostgrestError(error);
}

/** The current user's trial usage + subscription state (own row via RLS). */
export async function loadProfile(): Promise<{ trialEntriesUsed: number; subscriptionStatus: string | null }> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('profiles')
    .select('trial_entries_used,subscription_status')
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  const row = data as { trial_entries_used: number | null; subscription_status: string | null } | null;
  return {
    trialEntriesUsed: typeof row?.trial_entries_used === 'number' ? row.trial_entries_used : 0,
    subscriptionStatus: row?.subscription_status ?? null,
  };
}

/**
 * Mint a claim proving this session holds the CURRENT (anonymous) account.
 *
 * Must be called while still anonymous — `create_merge_claim` refuses any other
 * kind of session, because redeeming a claim deletes the account it names.
 */
export async function createMergeClaim(
  /** Bounds the request; the sign-in mints under the claim gate and must not hold it forever. */
  signal?: AbortSignal,
): Promise<{
  token: string;
  /**
   * The anonymous account this claim was minted from, from the same session read that authorised
   * the mint. The caller must not take it from a separate read: the session could move in between,
   * and the claim would then be settled against the wrong source (GOO-523).
   */
  sourceUid: string;
}> {
  const sourceUid = await requireSupabaseSession();
  // Checked after the session read, which the signal cannot interrupt: a caller that gave up while
  // it was pending must not have the mint sent afterwards (GOO-523).
  if (signal?.aborted) throw new Error('create_merge_claim abandoned before it was sent');
  const request = supabase.rpc('create_merge_claim');
  const { data, error } = await (signal ? request.abortSignal(signal) : request);
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string' || data.length === 0) {
    throw new Error('create_merge_claim returned no token');
  }
  return { token: data, sourceUid };
}

/**
 * Redeem a claim: move the anonymous account's journal into the CURRENT one.
 *
 * Called after the session has switched, so `auth.uid()` is the destination. The
 * RPC is single-use and dies with the anonymous account it consumes.
 *
 * `signal` bounds the wait (GOO-523). It reaches only the request itself, not the session read
 * before it. What an aborted call fails with depends on the fetch underneath and on timing: under
 * Expo's fetch, an abort before the response headers arrive surfaces as a generic "fetch failed"
 * error, and one while the body is being read as an AbortError. So a caller must detect an abort
 * from its own `signal.aborted`, never from the error, and read it as "outcome unknown", never as
 * spent: the server may still have committed.
 */
export async function claimAnonymousData(
  token: string,
  /** The DESTINATION account the journal should move into; see submitEntry (GOO-557). */
  expectedUid?: string | null,
  signal?: AbortSignal,
): Promise<void> {
  await requireSupabaseSession();
  // Checked after the session read, which the signal cannot interrupt: a caller that gave up while
  // it was pending, and may have released the claim gate, must not have the redemption sent
  // afterwards (GOO-523).
  if (signal?.aborted) throw new Error('claim_anonymous_data abandoned before it was sent');
  const request = supabase.rpc('claim_anonymous_data', { p_token: token });
  const { error } = await withExpectedCaller(
    signal ? request.abortSignal(signal) : request,
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
}
