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

export type SecureStoreFailureKind = 'interaction-denied' | 'keystore-error' | 'unavailable';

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
  if (denied) return 'interaction-denied';
  // Android Keystore failure signatures (GOO-490). These are device weather — a
  // daemon hiccup, a mid-unlock read, an OEM bug — not "SecureStore is gone", and
  // classifying them 'unavailable' routed a session read to the (post-migration,
  // empty) AsyncStorage fallback, which is how a second anonymous user got minted.
  const keystore = texts.some(
    (text) =>
      /keystore/i.test(text) ||
      /user not authenticated/i.test(text) ||
      /could not (encrypt|decrypt)/i.test(text) ||
      /error while (encrypting|decrypting)/i.test(text) ||
      /(GeneralSecurity|BadPadding|InvalidKey)Exception/i.test(text),
  );
  return keystore ? 'keystore-error' : 'unavailable';
}

/**
 * True only when expo-secure-store is genuinely absent from the binary (Expo Go,
 * a dev build without the native module). Transient keychain/Keystore outages
 * are classified 'unavailable' too but must NOT fall through to AsyncStorage
 * during a blob probe — post-migration that store is empty and the probe would
 * answer 'absent', clearing the marker and minting a second anonymous user.
 */
export function isSecureStoreModuleMissing(error: unknown): boolean {
  const texts = textsOf(error, new Set());
  return texts.some((text) =>
    // The last two alternatives are the New Architecture shape: TurboModuleRegistry
    // throws "'ExpoSecureStore' could not be found. Verify that a module by this
    // name is registered in the native binary."
    /module (is )?missing|cannot find native module|expo\.modules\.securestore|turbomoduleregistry|verify that a module by this name is registered/i.test(
      text,
    ),
  );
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
  // Cache first for EVERY kind (GOO-490): the in-memory value is a session this
  // process already proved; dropping it because one read threw converts a blip
  // into a re-authentication — or, for an anonymous user, a new account.
  if (hasCachedValue) return 'return-cached';
  // With no cache, a Keystore error READS the AsyncStorage fallback (review catch
  // on GOO-490): an unmigrated install's only session still lives there, and
  // 'empty' would orphan it — the very failure this ticket fixes. Reading is
  // harmless (post-migration the store is empty, which equals 'empty'); only the
  // SET side may never write the refresh token back to plaintext, and
  // recoverSecureSet keeps that guarantee.
  if (kind === 'keystore-error') return 'fallback-async';
  if (kind === 'unavailable') return 'fallback-async';
  return 'empty';
}

/**
 * How a failed set should recover.
 *
 * Keep the value in memory when the keychain is only locked so the in-process
 * session stays the one we just wrote. Fall back to AsyncStorage only when
 * SecureStore itself is unavailable.
 */
export function recoverSecureSet(kind: SecureStoreFailureKind): SecureSetRecovery {
  // Only a genuine outage may move the refresh token to plaintext; a locked
  // keychain or a Keystore hiccup keeps the value in memory for this process.
  return kind === 'unavailable' ? 'fallback-async' : 'keep-memory';
}

/**
 * Locked-device denials are not an outage, so they must not page. Real SecureStore
 * failures still do.
 *
 * This used to say "expected until existing WHEN_UNLOCKED items are rewritten". They are
 * never rewritten: expo-secure-store's set() carries kSecAttrAccessible only on the
 * SecItemAdd path, so an item that already exists keeps the class it was created with for
 * the life of the install. A sign-out clears the keys and the next write lands correctly
 * (GOO-588). The denial is expected either way — the reason is just not the one the old
 * comment gave.
 */
export function shouldReportSecureStoreFailureAsError(kind: SecureStoreFailureKind): boolean {
  return kind === 'unavailable';
}

export interface SecureStoreFailureReport {
  level: 'error' | 'warning';
  reason: 'securestore-failed' | 'keychain-locked' | 'keystore-error';
}

/**
 * What the adapter tells Sentry about a failure (GOO-490). A real outage pages;
 * a locked keychain or a Keystore hiccup is a warning that still carries its
 * reason, so the Android failure classes stay countable without waking anyone.
 */
export function secureStoreFailureReport(kind: SecureStoreFailureKind): SecureStoreFailureReport {
  if (kind === 'unavailable') return { level: 'error', reason: 'securestore-failed' };
  if (kind === 'keystore-error') return { level: 'warning', reason: 'keystore-error' };
  return { level: 'warning', reason: 'keychain-locked' };
}

/** Total read attempts before the adapter gives up on a transient Keystore error. */
export const SECURE_GET_MAX_ATTEMPTS = 3;

/**
 * Only Keystore errors are worth retrying (GOO-490): the daemon recovers in
 * milliseconds. A locked device stays locked and a missing module stays missing,
 * so retrying those only delays the recovery path they already have.
 */
export function shouldRetrySecureGet(kind: SecureStoreFailureKind, attempt: number): boolean {
  return kind === 'keystore-error' && attempt < SECURE_GET_MAX_ATTEMPTS;
}

/** Same bounded retry policy as reads — Keystore write hiccups are equally transient. */
export function shouldRetrySecureSet(kind: SecureStoreFailureKind, attempt: number): boolean {
  return shouldRetrySecureGet(kind, attempt);
}

/** 150ms, 300ms — bounded well under a second so sign-in never visibly stalls. */
export function secureGetRetryDelayMs(attempt: number): number {
  return 150 * attempt;
}

/**
 * One bounded SecureStore attempt sequence.
 *
 * Reads, writes, and the pre-sign-in blob probe all retry transient Keystore
 * failures. Keeping the loop here prevents one of those safety-sensitive paths
 * from quietly gaining a different attempt count or delay. Callers still own
 * their operation, recovery policy, and breadcrumb wording.
 */
export async function retrySecureStoreOperation<T>(
  operation: () => Promise<T>,
  options: {
    shouldRetry: (kind: SecureStoreFailureKind, attempt: number) => boolean;
    onRetry: (attempt: number) => void;
    wait: (delayMs: number) => Promise<void>;
  },
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!options.shouldRetry(classifySecureStoreFailure(error), attempt)) throw error;
      options.onRetry(attempt);
      await options.wait(secureGetRetryDelayMs(attempt));
    }
  }
}

/**
 * The non-secret "a session was persisted on this install" marker (GOO-490).
 *
 * Lives in AsyncStorage next to the secure blob it describes — it carries no
 * token, only the fact of existence — so a Keystore read failure cannot take
 * both out at once. `ensureSupabaseAuth` consults it before minting an
 * anonymous user: storage answering "nothing" while the marker says a session
 * exists means UNREADABLE, not absent, and a fresh anonymous account would
 * orphan the journal the session points at (the Play robo crawl's second
 * signup, 73 s after the first, was exactly this path).
 */
export function sessionPresenceKey(storageKey: string): string {
  return `goodparts.sessionPresent.${storageKey}`;
}

/**
 * The non-secret "this install's session is split into N chunks" record (GOO-535).
 *
 * Beside the presence marker, in AsyncStorage, and non-secret for the same reason: it
 * holds a small integer and never a token. It exists because removal has to know how many
 * chunk keys to delete, and the count the keychain itself holds is exactly the thing that
 * cannot be decrypted in the failure this escape hatch is for. Without it, removal had
 * only a bounded sweep of indices to guess with.
 */
export function sessionChunkCountKey(storageKey: string): string {
  return `goodparts.sessionChunkCount.${storageKey}`;
}

/**
 * The recorded count, or null for anything this did not write — including `0`, which is
 * not a session any write produces (an empty value is still one chunk). Null means "no
 * record", which sends removal to the bounded sweep rather than to a count of zero.
 */
export function parseRecordedChunkCount(raw: string | null): number | null {
  if (raw === null || !/^\d+$/.test(raw)) return null;
  const count = Number(raw);
  return count > 0 ? count : null;
}

/**
 * What to record for a write of `count` chunks: a HIGH-WATER MARK, never a decrease.
 *
 * A write that shrinks from three chunks to two prunes chunk 2 itself, but the prune is
 * best-effort and a failed one strands it. Recording the larger number keeps that orphan
 * inside the next removal's range; the cost is a no-op delete, against a fragment of a
 * previous session left in secure storage.
 */
export function recordedChunkCountAfterWrite(recorded: number | null, count: number): number {
  return Math.max(recorded ?? 0, count);
}

export function shouldBlockAnonymousSignIn(sessionMarkerPresent: boolean): boolean {
  return sessionMarkerPresent;
}

/** Whether a persisted session blob still exists anywhere we wrote one (GOO-490). */
export type SessionBlobProbe = 'present' | 'absent' | 'unreadable';

/**
 * GOO-490 blocks minting when a persisted session blob still exists or cannot be
 * ruled out. The marker is advisory — a successful secure write can outlive a failed
 * marker write, and probing only when marker=true skipped that case and minted a
 * second anonymous user over the real session (journal orphan). The marker can also
 * outlive the blob (stale marker); caller clears marker=true + blob=absent before
 * minting.
 */
export function shouldBlockAnonymousSignInWithBlobProbe(blobProbe: SessionBlobProbe): boolean {
  return blobProbe !== 'absent';
}

/** Outcome for ensureSupabaseAuth once marker + blob probe have both been read. */
export type AnonymousSignInGateDecision = 'block' | 'clear-marker-then-mint' | 'mint';

/**
 * Decide whether to block minting, clear a stale marker first, or mint immediately.
 * ensureSupabaseAuth always probes the blob (#345) and then applies this decision.
 */
export function resolveAnonymousSignInGate(
  sessionMarkerPresent: boolean,
  blobProbe: SessionBlobProbe,
): AnonymousSignInGateDecision {
  if (shouldBlockAnonymousSignInWithBlobProbe(blobProbe)) return 'block';
  if (sessionMarkerPresent && blobProbe === 'absent') return 'clear-marker-then-mint';
  return 'mint';
}
