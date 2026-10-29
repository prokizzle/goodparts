/**
 * The look-back push switch's client calls (GOO-603, backend migration 20261029000100). Import from
 * './journal'. The worker sends the push; the app only reads and sets the account's opt-in.
 */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { fromPostgrestError } from '../utils/errors';

/**
 * This phone's IANA zone, or null when the runtime cannot say. The server counts a part's months
 * in it, as the card does on the phone; null keeps the zone already stored, or UTC.
 */
export function deviceTimeZone(): string | null {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === 'string' && zone.length > 0 ? zone : null;
  } catch {
    return null;
  }
}

/** Whether `expectedUid` turned the look-back push on. No profile row yet reads as off. */
export async function loadPartMonthPush(expectedUid: string): Promise<boolean> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('profiles')
    .select('part_month_push')
    .eq('user_id', expectedUid)
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  return (data as { part_month_push?: unknown } | null)?.part_month_push === true;
}

/**
 * Turn the look-back push on or off for `expectedUid`, storing this phone's zone with it. Pinned to
 * that uid like the other account-scoped writes: if the session moved to another account, the
 * server refuses with session_mismatch. Resolves with the value the server stored.
 */
export async function setPartMonthPush(enabled: boolean, expectedUid: string): Promise<boolean> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('set_part_month_push', { p_enabled: enabled, p_time_zone: deviceTimeZone() }),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'boolean') throw new Error('set_part_month_push returned an unexpected response');
  return data;
}
