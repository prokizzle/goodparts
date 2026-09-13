import { useEffect, useRef } from 'react';

/**
 * Clears a screen's LOCAL copy of account data when the account changes.
 *
 * The store's session guards stop another account's rows being written into the store, and
 * `clearAccountScopedState` empties it at a switch — but a mounted detail screen keeps its own
 * `useState` copy of whatever it fetched, and falls back to that copy precisely when the store
 * is empty. The root stack keeps those screens mounted while Settings and sign-in are pushed
 * on top, so a switch can otherwise leave the previous account's insight, part or mention on
 * screen behind the sheet that switched it (GOO-556).
 *
 * Takes `uid` rather than reading the store, so this stays testable: importing journalStore
 * here would pull supabase-js and the Firebase SDK into the hook's test environment, which is
 * the same reason the store itself has no test file.
 *
 * Keyed on `uid` rather than the session generation because a screen only cares that the
 * account changed, and `uid` is already what it renders against.
 */
export function useResetOnAccountChange(uid: string | null, reset: () => void): void {
  // Seeded with the CURRENT uid, not null: a screen mounted after sign-in would otherwise see
  // a change on its first effect and throw away a load that is perfectly valid.
  const seen = useRef(uid);

  useEffect(() => {
    if (seen.current === uid) return;
    seen.current = uid;
    reset();
  }, [uid, reset]);
}
