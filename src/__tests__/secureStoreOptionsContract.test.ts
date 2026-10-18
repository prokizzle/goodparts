import { readFileSync } from 'fs';
import { join } from 'path';

import { SESSION_KEYCHAIN_ACCESSIBILITY } from '../services/secureStoreAccess';

/**
 * The keychain accessibility class the session is written with, asserted against the shared
 * options used by the probe and storage adapter (GOO-588).
 *
 * The SecureStore options live in `src/supabase/sessionPresence.ts`; the storage adapter is
 * excluded from coverage (see `collectCoverageFrom` in package.json), so nothing in the suite
 * reaches the adapter's use of those options. Rewriting the shared option to
 * `SecureStore.WHEN_UNLOCKED` — the default, and the exact regression GOODPARTS-IOS-17 was
 * filed for — passes typecheck and every test.
 *
 * That is worse than an ordinary untested line, because the class is applied at write time
 * and CANNOT be upgraded afterwards: expo-secure-store's `set()` puts `kSecAttrAccessible`
 * only in its `SecItemAdd` query, so an item written with the wrong class keeps it until the
 * user signs out. A regression here would be silently permanent for every install that
 * wrote a session while it was live.
 *
 * Asserted statically rather than by importing the module, following
 * `recordingProviderMount.test.ts` and `expoConfigContract.test.ts`: importing it would drag
 * in expo-secure-store and AsyncStorage native modules for a one-line contract, and the
 * property worth pinning is that the value is DERIVED from the shared constant rather than
 * written as a literal that can drift from it.
 */

const OPTIONS = join(__dirname, '../supabase/sessionPresence.ts');

describe('secure session store options', () => {
  const source = readFileSync(OPTIONS, 'utf8');

  it('builds keychainAccessible from the shared constant, not a literal', () => {
    expect(source).toContain('keychainAccessible: SecureStore[SESSION_KEYCHAIN_ACCESSIBILITY]');
  });

  it('never writes the session with an inline accessibility class', () => {
    // Any `keychainAccessible:` whose value is not the shared constant — a literal, or a
    // different SecureStore member — is the regression this file exists to catch.
    const assignments = source.match(/keychainAccessible:\s*[^,\n}]+/g) ?? [];
    expect(assignments).toEqual(['keychainAccessible: SecureStore[SESSION_KEYCHAIN_ACCESSIBILITY]']);
  });

  it('pins the constant itself to AFTER_FIRST_UNLOCK', () => {
    // WHEN_UNLOCKED is unreadable from the background (GOODPARTS-IOS-17); THIS_DEVICE_ONLY
    // would not survive a backup restore, and for an anonymous user the session IS the
    // account.
    expect(SESSION_KEYCHAIN_ACCESSIBILITY).toBe('AFTER_FIRST_UNLOCK');
  });
});

describe('the merge-claim store', () => {
  const CLAIM_STORE = join(__dirname, '../services/claimSecureStore.ts');
  const claimSource = readFileSync(CLAIM_STORE, 'utf8');

  it('builds keychainAccessible from the shared constant, not a literal', () => {
    const assignments = claimSource.match(/keychainAccessible:[^,}\n]+/g) ?? [];
    expect(assignments).toEqual(['keychainAccessible: SecureStore[SESSION_KEYCHAIN_ACCESSIBILITY]']);
  });
});
