/**
 * The app's door to the vault (decision 031 step 13, GOO-1034 PR2): the worker routes under
 * EXPO_PUBLIC_VAULT_URL that read the journal with the caller's own session and open its sealed
 * values. Each read module asks `vaultReadsOn()` and, when it is on, calls the vault instead of
 * PostgREST; when it is off, nothing here is touched and the module reads as it always has.
 *
 * On means two things at once: the URL is set (the EAS project env sets it for production and
 * preview; a build without one has no vault) and the `vault_reads` kill switch is on. A missing
 * switch row reads as off (services/killSwitches.ts), so the flip is the server's to make and to
 * take back without an OTA. The write modules ask `vaultWritesOn()`, the same with `vault_writes`
 * (GOO-1034 PR3), so reads and writes flip apart.
 *
 * Every call carries the session's own JWT and the expected-caller header the account-scoped RPCs
 * read (GOO-856). The vault forwards its caller's own uid to those RPCs, not this header, so the
 * account pin a write names (`expectedUid`, GOO-557) is checked twice. Here, against the session
 * whose token is sent: a session that moved to another account is refused with `session_mismatch`
 * before anything leaves the phone, as the server would refuse it on the PostgREST path. And in the
 * vault (GOO-1168), which refuses a POST whose header names another account than its token's with
 * 409 `account_mismatch`: the uid and the token are read in two steps, and a session that changed
 * between them is caught there. That answer is rethrown as `session_mismatch` (28000), so every
 * caller handles it as the server's own refusal.
 *
 * Any other error answer is `{error: code}`; it is rethrown in the shape the app's PostgREST
 * handling already reads (`<code> [code=<status>]`), so `isSessionMismatch` and the refusal
 * matchers keep working. A network failure is rethrown as it came.
 */
import { supabase, requireSupabaseSession } from '../supabase/config';
import { EXPECTED_CALLER_HEADER, SESSION_MISMATCH } from '../supabase/expectedCaller';
import { isFeatureOn } from '../services/killSwitches';
import { fromPostgrestError } from '../utils/errors';

export type VaultParams = Readonly<Record<string, string | number | null | undefined>>;

/** The most rows one vault list answers (worker vault/limits.ts VAULT_LIMITS.pageMax); above it is a 400. */
export const VAULT_PAGE_MAX = 100;

/** A caller's limit as the vault accepts it: one page at most. The cursor-paged lists go through `vaultList`. */
export function vaultLimit(limit: number): number {
  return Math.min(limit, VAULT_PAGE_MAX);
}

/** One page of a cursor-paged vault list (/entries, /parts, /persons, /insights, /prompts). */
export interface VaultPage<R> {
  items: R[];
  next_cursor: string | null;
}

/**
 * Up to `limit` rows of a cursor-paged list, in the vault's order. The vault answers at most
 * VAULT_PAGE_MAX a call, and two readers ask for more: the journal's refresh re-reads every page
 * the user scrolled (journalStore MAX_RELOAD, plus the probe row that says whether more remain),
 * and the merge picker lists 500 parts. Clamping those to one page dropped rows and read as "no
 * more entries", so this follows next_cursor until it holds `limit` rows or the vault runs out. A
 * request that fits one page is one call, as before. `cursor` is where the first page starts
 * (loadMoreEntries); null is the top of the list.
 */
export async function vaultList<R>(path: string, limit: number, cursor: string | null = null): Promise<R[]> {
  let items: readonly R[] = [];
  let next: string | null = cursor;
  for (;;) {
    const page = await vaultGet<VaultPage<R>>(path, {
      limit: vaultLimit(limit - items.length),
      ...(next === null ? {} : { cursor: next }),
    });
    items = [...items, ...page.items];
    // An empty page with a cursor would loop for ever; the vault never sends one, so it reads as the end.
    if (items.length >= limit || page.next_cursor === null || page.items.length === 0) return [...items];
    next = page.next_cursor;
  }
}

/** The vault's origin and prefix, or null when this build has none. */
export function vaultBaseUrl(): string | null {
  const raw = process.env.EXPO_PUBLIC_VAULT_URL?.trim() ?? '';
  if (raw === '') return null;
  return raw.replace(/\/+$/, '');
}

/** Whether the read modules go through the vault: a URL, and the switch on. */
export function vaultReadsOn(): boolean {
  return vaultBaseUrl() !== null && isFeatureOn('vault_reads');
}

/** Whether the write modules go through the vault: a URL, and the `vault_writes` switch on. */
export function vaultWritesOn(): boolean {
  return vaultBaseUrl() !== null && isFeatureOn('vault_writes');
}

/** The vault's keyset cursor for the feed (worker vault/cursor.ts): base64url JSON of the sort key. */
export function createdCursorBefore(createdAt: string): string {
  // An all-zero id sorts before every real one, so this is exactly `created_at < createdAt`, which
  // is what the PostgREST path asks (journalEntryFeed.ts loadMoreEntries).
  const json = JSON.stringify({ k: 'c', c: createdAt, i: '00000000-0000-0000-0000-000000000000' });
  return base64Url(json);
}

function base64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** True for the error `vaultGet` throws for a 404, which a detail read answers with null. */
export function isVaultNotFound(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith('not_found [code=404');
}

/** The vault's 409 when a POST's expected-caller header is not its token's account (GOO-1168). */
const VAULT_ACCOUNT_MISMATCH = 'account_mismatch';

async function session(): Promise<{ uid: string; token: string }> {
  const uid = await requireSupabaseSession();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('vault: no session token');
  return { uid, token };
}

function url(path: string, params?: VaultParams): string {
  const base = vaultBaseUrl();
  if (base === null) throw new Error('vault: EXPO_PUBLIC_VAULT_URL is not set');
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === null || value === undefined) continue;
    query.set(key, String(value));
  }
  const search = query.toString();
  return `${base}${path}${search ? `?${search}` : ''}`;
}

async function answer<T>(response: Response): Promise<T> {
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (response.ok) return body as T;
  const record = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const code = typeof record.error === 'string' ? record.error : `vault_http_${response.status}`;
  if (code === VAULT_ACCOUNT_MISMATCH) throw Object.assign(new Error(SESSION_MISMATCH), { code: '28000' });
  const detail = typeof record.detail === 'string' ? record.detail : null;
  throw fromPostgrestError({ message: code, code: String(response.status), details: detail });
}

/** GET one vault route as the signed-in user. */
export async function vaultGet<T>(path: string, params?: VaultParams): Promise<T> {
  const { uid, token } = await session();
  const response = await fetch(url(path, params), {
    method: 'GET',
    headers: { authorization: `Bearer ${token}`, [EXPECTED_CALLER_HEADER]: uid },
  });
  return answer<T>(response);
}

/**
 * POST one vault route as the signed-in user, with a JSON body (`{}` when there is nothing to say).
 * With `expectedUid`, the account the write belongs to: refused as `session_mismatch` when the
 * session is now another account's, with the code the server's own refusal carries (28000), so
 * every caller's handling of that refusal is unchanged. The expected-caller header names the uid
 * just held to that account (or the session's, for a write that names none), and the vault holds
 * the token to it (GOO-1168).
 */
export async function vaultPost<T>(path: string, body: unknown = {}, expectedUid?: string | null): Promise<T> {
  const { uid, token } = await session();
  if (expectedUid && expectedUid !== uid) throw Object.assign(new Error(SESSION_MISMATCH), { code: '28000' });
  const response = await fetch(url(path), {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      [EXPECTED_CALLER_HEADER]: uid,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  return answer<T>(response);
}
