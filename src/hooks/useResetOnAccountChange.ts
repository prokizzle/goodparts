import { useEffect, useRef } from 'react';

/**
 * The key a detail screen resets on: the account, plus the store's `accountDataGeneration`.
 *
 * The uid alone misses rows that arrive in an account without a session transition. Signing in
 * swaps the session first and redeems the merge claim after, so a screen reset at the swap
 * refetches before the anonymous account's rows have moved, and settles on "not found" or an
 * empty list. A deferred claim can land much later, from a foreground or reconnect retry, still
 * under the same uid (GOO-523). The generation advances whenever those rows may have arrived.
 */
export function accountDataKey(uid: string | null, generation: number): string | null {
  return uid === null ? null : `${uid}#${generation}`;
}

/** Both keys name the same signed-in account (only the data generation may differ). */
export function isSameAccount(a: string | null, b: string | null): boolean {
  if (a === null || b === null) return false;
  return a.slice(0, a.lastIndexOf('#')) === b.slice(0, b.lastIndexOf('#'));
}

/**
 * Clears a screen's LOCAL copy of account data when the account changes, or when rows may have
 * moved into it (see {@link accountDataKey}).
 *
 * The store's session guards stop another account's rows being written into the store, and
 * `clearAccountScopedState` empties it at a switch — but a mounted detail screen keeps its own
 * `useState` copy of whatever it fetched, and falls back to that copy precisely when the store
 * is empty. The root stack keeps those screens mounted while Settings and sign-in are pushed
 * on top, so a switch can otherwise leave the previous account's insight, part or mention on
 * screen behind the sheet that switched it (GOO-556).
 *
 * Takes the key rather than reading the store, so this stays testable: importing journalStore
 * here would pull supabase-js and the Firebase SDK into the hook's test environment, which is
 * the same reason the store itself has no test file.
 */
export function useResetOnAccountChange(accountKey: string | null, reset: () => void): void {
  // Seeded with the CURRENT key, not null: a screen mounted after sign-in would otherwise see
  // a change on its first effect and throw away a load that is perfectly valid.
  const seen = useRef(accountKey);

  useEffect(() => {
    if (seen.current === accountKey) return;
    seen.current = accountKey;
    reset();
  }, [accountKey, reset]);
}
