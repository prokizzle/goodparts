// Reading the reply from delete_claimed_anonymous_accounts (GOO-580).
//
// This lives here rather than in `supabase/auth.ts` because that file is excluded from
// coverage (`collectCoverageFrom` in package.json), so a rule written there is untested by
// construction — and this one decides whether an account deletion may be described to the
// user as complete. See `apps/goodparts/CLAUDE.md` on that exclusion list being a hazard
// rather than a footnote.
//
// Pure: no I/O, no clock, no mutation.

/**
 * What the server did with one presented token.
 *
 * `deleted` — the source account and its journal are gone.
 * `absent`  — no claim row: unknown token, or one whose source was already removed and took
 *             the row with it. Nothing to redeem and nothing to strand.
 * `retained` — the claim row EXISTS and the server refused to act on it (expired, or naming
 *             an account that is no longer anonymous). The journal is still on the server.
 */
export type ErasedClaimStatus = 'deleted' | 'absent' | 'retained';

/** One row of delete_claimed_anonymous_accounts: a presented token and its outcome. */
export interface ErasedClaim {
  token: string;
  status: ErasedClaimStatus;
  artifacts: number;
}

/**
 * Rows the RPC returned, or null when the response was not the shape this code understands.
 *
 * Null rather than an empty array, because the two mean opposite things here. An empty array
 * is "the server acted on nothing", which is a real answer. A scalar, a null, or a row whose
 * token is not a string means we did not understand the reply — and narrowing that to `[]`
 * would let the caller report zero artifacts, clear no claims, and then delete the
 * destination account while the source journals are still there and the UI says the deletion
 * is complete. PostgREST types this as unknown JSON, so the shape is worth checking rather
 * than assuming.
 */
export function erasedClaims(data: unknown): ErasedClaim[] | null {
  if (!Array.isArray(data)) return null;
  const rows: ErasedClaim[] = [];
  for (const row of data) {
    if (typeof row !== 'object' || row === null) return null;
    const { token, status, artifacts } = row as {
      token?: unknown;
      status?: unknown;
      artifacts?: unknown;
    };
    if (typeof token !== 'string') return null;
    if (status !== 'deleted' && status !== 'absent' && status !== 'retained') return null;
    if (artifacts !== undefined && typeof artifacts !== 'number') return null;
    rows.push({ token, status, artifacts: typeof artifacts === 'number' ? artifacts : 0 });
  }
  return rows;
}
