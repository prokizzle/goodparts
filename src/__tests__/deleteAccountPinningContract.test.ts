import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * delete_account is only ever sent with a captured uid, asserted against the source.
 *
 * `deleteAccount()` is driven by accountDeletion.test.ts. The coordinator now lives in
 * `supabase/accountDeletion.ts`, so this contract reads that module for the guard an ABSENCE a
 * harness cannot see (below).
 *
 * What it guards: `withExpectedCaller` deliberately sends NO header for a null uid, so that
 * installs on older bundles — which have no uid to state — keep working instead of being
 * rejected. The consequence is that an unpinned `delete_account` acts on whatever session the
 * request carries when it lands. Between reading the session and sending that request,
 * `deleteAccount` awaits an audio purge and a claim erasure, which is ample room for a
 * sign-in to complete. Without the early return, a deletion started with no session would
 * then delete the account that had just appeared.
 *
 * Asserted on the source rather than through a harness because the failure is the ABSENCE of
 * a guard, and a harness that never constructs the sessionless case would pass just as
 * happily without it.
 */
const SOURCE = readFileSync(join(__dirname, '..', 'supabase', 'accountDeletion.ts'), 'utf8');

/** The body of `export async function deleteAccount`, up to the next top-level declaration. */
function deleteAccountSource(): string {
  const start = SOURCE.indexOf('export async function deleteAccount(');
  expect(start).toBeGreaterThan(-1);
  const rest = SOURCE.slice(start);
  const end = rest.indexOf('\nexport ', 1);
  return end === -1 ? rest : rest.slice(0, end);
}

it('refuses to proceed without a captured uid', () => {
  const body = deleteAccountSource();
  expect(body).toMatch(/if \(!uid\) throw/);
});

it('takes the uid from the session read, and that read precedes the refusal', () => {
  const body = deleteAccountSource();
  const sessionRead = body.indexOf('const sessionUser = sessionData?.session?.user;');
  const uidRead = body.indexOf('const uid = sessionUser?.id;');
  const refusal = body.indexOf('if (!uid) throw');
  expect(sessionRead).toBeGreaterThan(-1);
  expect(uidRead).toBeGreaterThan(sessionRead);
  expect(refusal).toBeGreaterThan(uidRead);
});

it('never passes a nullable uid to the expected-caller wrapper', () => {
  // `uid ?? null` was the shape that sent the destructive RPC unpinned. The guard above makes
  // the fallback unnecessary, so its reappearance means the guard was removed or bypassed.
  const body = deleteAccountSource();
  expect(body).toContain("withExpectedCaller(supabase.rpc('delete_account'), uid)");
  expect(body).toContain("withExpectedCaller(supabase.rpc('delete_account', { p_with_providers: true }), uid)");
  expect(body).not.toContain('uid ?? null');
});

it('sends delete_account only through the expected-caller wrapper', () => {
  // A bare supabase.rpc('delete_account') would carry no header at all.
  const body = deleteAccountSource();
  // Both forms: the no-argument one and GOO-1046's, which answers the provider statuses.
  const bare = body.match(/supabase\.rpc\('delete_account'(, \{ p_with_providers: true \})?\)/g) ?? [];
  const wrapped =
    body.match(/withExpectedCaller\(supabase\.rpc\('delete_account'(, \{ p_with_providers: true \})?\), uid\)/g) ?? [];
  expect(bare).toHaveLength(2);
  expect(bare).toHaveLength(wrapped.length);
});

it('reports its outcome through summarizeDeletion, not residue math of its own', () => {
  // The residue math (never adding claimed.artifacts on top of delete_account's own count, which
  // already includes anonymous sources erased in an earlier attempt) lives in summarizeDeletion
  // and is unit-tested there (audioPurgeOutcome.test.ts, GOO-550). Arithmetic creeping back in
  // here would be outside the coverage gate again.
  const body = deleteAccountSource();
  expect(body).toContain('return summarizeDeletion({ audio: purge, residue: answer, claimed });');
  expect(body).not.toMatch(/outstandingArtifacts/);
});
