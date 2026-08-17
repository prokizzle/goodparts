/**
 * Decisions the keychain session adapter makes when SecureStore fails.
 *
 * Split out of `src/supabase/secureStorage.ts` because that file is excluded
 * from coverage — a branch written there cannot fail CI. GOODPARTS-IOS-17 is
 * the failure these predicates exist to classify: a background read of a
 * WHEN_UNLOCKED item throws "User interaction is not allowed", and treating
 * that as "SecureStore is gone" either writes the refresh token back to
 * AsyncStorage or reports no session so a second anonymous user is minted.
 */

/**
 * The expo-secure-store export the adapter must pass as `keychainAccessible`.
 *
 * Default is `WHEN_UNLOCKED`, which is unreadable while the device is locked
 * or the app is backgrounded. `AFTER_FIRST_UNLOCK` is the class Expo documents
 * for "access the item when the phone is locked". Not `THIS_DEVICE_ONLY`: an
 * anonymous session is the account, and must survive an encrypted backup restore.
 */
export const SESSION_KEYCHAIN_ACCESSIBILITY = 'AFTER_FIRST_UNLOCK' as const;

export type SecureStoreFailureKind = 'interaction-denied' | 'unavailable';

export type SecureGetRecovery = 'return-cached' | 'empty' | 'fallback-async';

export type SecureSetRecovery = 'keep-memory' | 'fallback-async';

function textsOf(value: unknown, seen: Set<unknown>): string[] {
  if (value == null || seen.has(value)) return [];
  if (typeof value === 'string') return [value];
  if (typeof value !== 'object') return [];
  seen.add(value);
  const { message, cause } = value as { message?: unknown; cause?: unknown };
  const texts: string[] = [];
  if (typeof message === 'string') texts.push(message);
  if (cause !== undefined) texts.push(...textsOf(cause, seen));
  return texts;
}

/**
 * True when the platform refused the keychain because it would have needed
 * the user (device locked, no UI allowed) — not because SecureStore is missing.
 */
export function classifySecureStoreFailure(error: unknown): SecureStoreFailureKind {
  const texts = textsOf(error, new Set());
  const denied = texts.some(
    (text) =>
      /user interaction is not allowed/i.test(text) || /errSecInteractionNotAllowed/i.test(text),
  );
  return denied ? 'interaction-denied' : 'unavailable';
}

/**
 * How a failed get should recover.
 *
 * A locked-device miss with a cached session must return the cache — `null`
 * here is how background refresh becomes a second anonymous account.
 * A locked-device miss with no cache must NOT fall back to AsyncStorage:
 * after migration the plaintext copy is gone, and a set-side fallback would
 * put the refresh token back into unencrypted storage.
 */
export function recoverSecureGet(
  kind: SecureStoreFailureKind,
  hasCachedValue: boolean,
): SecureGetRecovery {
  if (kind === 'unavailable') return 'fallback-async';
  return hasCachedValue ? 'return-cached' : 'empty';
}

/**
 * How a failed set should recover.
 *
 * Keep the value in memory when the keychain is only locked so the in-process
 * session stays the one we just wrote. Fall back to AsyncStorage only when
 * SecureStore itself is unavailable.
 */
export function recoverSecureSet(kind: SecureStoreFailureKind): SecureSetRecovery {
  return kind === 'interaction-denied' ? 'keep-memory' : 'fallback-async';
}

/**
 * Locked-device denials are expected until existing WHEN_UNLOCKED items are
 * rewritten; they are not an outage. Real SecureStore failures still page.
 */
export function shouldReportSecureStoreFailureAsError(kind: SecureStoreFailureKind): boolean {
  return kind === 'unavailable';
}
