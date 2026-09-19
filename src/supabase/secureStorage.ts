import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import * as SecureStore from 'expo-secure-store';

import {
  chunkCountKey,
  chunkKey,
  decodeChunkMeta,
  encodeChunkMeta,
  isCompleteValue,
  isSafeSecureStoreKey,
  joinChunks,
  splitIntoChunks,
  staleChunkKeys,
  unreadableBlobChunkKeys,
  utf8ByteLength,
} from '../services/secureSessionChunks';
import {
  SESSION_KEYCHAIN_ACCESSIBILITY,
  classifySecureStoreFailure,
  isSecureStoreModuleMissing,
  recoverSecureGet,
  recoverSecureSet,
  secureGetRetryDelayMs,
  secureStoreFailureReport,
  sessionPresenceKey,
  shouldRetrySecureGet,
  shouldRetrySecureSet,
  type SecureStoreFailureKind,
  type SessionBlobProbe,
} from '../services/secureStoreAccess';
import { addAppBreadcrumb } from '../services/sentry';
import { toError } from '../utils/errors';

/**
 * WHEN_UNLOCKED (SecureStore's default) is unreadable from the background —
 * GOODPARTS-IOS-17, every event `in_foreground: false`. AFTER_FIRST_UNLOCK is
 * the class Expo documents for locked-device reads. Applied at write time.
 *
 * IT DOES NOT UPGRADE AN EXISTING ITEM, and `remember()` below cannot make it.
 * This comment used to claim "a successful read of a pre-upgrade item is
 * rewritten once so old installs pick it up". That is false on iOS, and the
 * reason is in the vendored module rather than in anything here:
 * `expo-secure-store@57.0.1`'s `set()` puts `kSecAttrAccessible` only into the
 * `SecItemAdd` query (ios/SecureStoreModule.swift:98, add at :112). An item
 * that already exists returns `errSecDuplicateItem` and falls through to
 * `update()`, whose dictionary is `[kSecValueData: valueData]` alone (:131,
 * `SecItemUpdate` at :137). `keychainService` is unset, so pre-fix and post-fix
 * writes address the same item, and it keeps `kSecAttrAccessibleWhenUnlocked`
 * for the life of the install.
 *
 * WHO THIS AFFECTS: installs that wrote chunked session keys between `d2a4324`
 * (2026-08-05) and `8c71ce2` (2026-08-16) and have never signed out. The
 * consequence is a background token refresh skipped while the DEVICE is locked,
 * plus a countable `keychain-locked` warning — not data loss, because
 * `recoverSecureGet` serves the cached session and a cacheless cold read fails
 * closed through the GOO-490 mint gate.
 *
 * THE REMEDY IS A SIGN-OUT. `removeSecure` deletes the count key and every
 * chunk key, so the next write is a genuine `SecItemAdd` and lands on
 * AFTER_FIRST_UNLOCK. Nothing here has to migrate anything.
 *
 * Versioning the key namespace (`v2.` on `chunkKey`/`chunkCountKey`) would make
 * the upgrade write a real add and fix it without a sign-out. It is NOT done
 * here deliberately — see GOO-588. It is a write-verify-delete migration of the
 * session keys, in the module whose failure mode is minting a second anonymous
 * user and orphaning a journal (GOO-490, and 579/580/582 after it), bought for a
 * cohort that is currently a handful of test installs. If that cohort ever turns
 * out to be real users, do it then, and delete the v1 keys only after reading
 * the v2 keys back — never before, because `markSessionPresent` has already
 * fired by that point and marker-present plus blob-absent is exactly the
 * mint-a-second-user path.
 */
const STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore[SESSION_KEYCHAIN_ACCESSIBILITY],
};

/** Last value we successfully read or wrote this process — used when the keychain is only locked. */
const memoryCache = new Map<string, string>();

/**
 * Supabase's `storage` adapter, backed by the platform keychain instead of AsyncStorage.
 *
 * AsyncStorage is unencrypted app-container storage. The value it held is the Supabase
 * session, and the session carries the REFRESH TOKEN — ongoing access to the account,
 * readable from an unencrypted device backup and readable outright on a rooted or
 * jailbroken device. iOS Keychain and Android Keystore are what that secret wanted.
 *
 * All the arithmetic (splitting, rejoining, integrity) is in
 * `src/services/secureSessionChunks.ts`, tested to 100%. What is left here is I/O and
 * the one-time migration, which is why this file sits alongside the other
 * coverage-excluded `src/supabase/*` modules.
 *
 * Two things this deliberately does NOT do:
 *
 *  - **Throw.** No method here rejects. A locked-device denial (GOODPARTS-IOS-17)
 *    returns the in-memory session rather than pretending SecureStore is gone; a
 *    real outage still degrades to AsyncStorage. The fallbacks themselves are
 *    guarded. This adapter sits directly under sign-in; a throw is an app that
 *    cannot authenticate, which is worse than a secret stored the way it was
 *    stored yesterday.
 *
 *    The cost of that guarantee is that a caller CANNOT learn a write failed. One caller
 *    needs to — `auth.ts` refuses sign-in when the merge claim cannot be stored, because
 *    proceeding strands an anonymous user's journal. It confirms by reading back rather
 *    than by catching, since there is nothing here left to catch.
 *  - **Delete the AsyncStorage copy before the secure copy is readable.** The migration
 *    writes, reads back, and only then removes. A user of this app may be anonymous,
 *    and for them the session IS their account — losing it orphans their journal.
 */

/** True once a dev-build has logged the real session size (see `logSizeOnce`). */
let loggedSize = false;

/**
 * Report the measured size of the real session, once, in development.
 *
 * The chunk budget was set from a session minted by this project's local GoTrue (2112
 * bytes). That is a lower bound on production — a longer `iss` claim and a longer
 * refresh token both push it up — so this prints the real number the first time a
 * session is actually written on a device, turning "verify the size on hardware" into
 * something the app reports rather than something someone has to remember to measure.
 */
function logSizeOnce(key: string, value: string, chunks: number): void {
  if (!__DEV__ || loggedSize) return;
  loggedSize = true;
  console.log(
    `[goodparts] secure session size: ${utf8ByteLength(value)} bytes in ${chunks} chunk(s) (key ${key})`,
  );
}

/** Best-effort delete; a key that was never written is not an error. */
async function deleteQuietly(key: string): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(key, STORE_OPTIONS);
  } catch {
    /* nothing to remove, or the platform refused — either way there is nothing to do */
  }
}

function reportSecureFailure(error: unknown, flow: string): ReturnType<typeof classifySecureStoreFailure> {
  const kind = classifySecureStoreFailure(error);
  const report = secureStoreFailureReport(kind);
  if (report.level === 'error') {
    Sentry.captureException(toError(error), { tags: { flow, reason: report.reason } });
  } else {
    // Warning-level CAPTURE, not only a breadcrumb (GOO-490): Keystore failures on
    // Android are the path that used to mint a second anonymous user, and they have
    // to be countable in Sentry by reason without paging as an outage.
    Sentry.captureMessage(`secure storage ${report.reason}`, {
      level: 'warning',
      tags: { flow, reason: report.reason },
      extra: { originalMessage: toError(error).message },
    });
    addAppBreadcrumb('secureStorage', `secure storage ${report.reason}`, { flow }, 'warning');
  }
  return kind;
}

/**
 * Best-effort non-secret marker: "a session was persisted on this install" (GOO-490).
 * Returns the write so callers on ordering-sensitive paths can await it; the hot
 * set/read paths deliberately fire-and-forget (a late `true` only narrows the guard).
 */
function markSessionPresent(key: string, present: boolean): Promise<void> {
  const marker = sessionPresenceKey(key);
  return (present ? AsyncStorage.setItem(marker, '1') : AsyncStorage.removeItem(marker)).catch(
    () => {
      /* the marker is advisory; losing it degrades to the old behaviour */
    },
  );
}

/**
 * Whether a session was persisted on this install (GOO-490). Read by
 * `ensureSupabaseAuth` before minting an anonymous user: storage answering
 * "nothing" while this says a session exists means UNREADABLE, not absent.
 */
export async function hasPersistedSessionMarker(key: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(sessionPresenceKey(key))) === '1';
  } catch {
    return false;
  }
}

/** Clear a stale presence marker after confirming the session blob is gone. */
export async function clearSessionMarker(key: string): Promise<void> {
  await markSessionPresent(key, false);
}

/**
 * Whether any session bytes still exist in secure or legacy storage (GOO-490).
 * Used before blocking anonymous sign-in on a presence marker alone.
 */
export async function probePersistedSessionBlob(key: string): Promise<SessionBlobProbe> {
  return (await probePersistedSessionBlobDetail(key)).probe;
}

/**
 * The probe, plus the kind of secure-store failure behind an 'unreadable' answer (null when
 * there was none). The kind never changes the gate — an unreadable blob blocks minting whatever
 * the reason — it only tells ensureSupabaseAuth whether the refusal is worth counting toward
 * the fresh-start offer (GOO-535): a locked iOS keychain is not.
 */
export async function probePersistedSessionBlobDetail(key: string): Promise<SessionBlobProbeDetail> {
  const probe = await probeBlob(key);
  return typeof probe === 'string' ? { probe, failure: null } : probe;
}

export interface SessionBlobProbeDetail {
  probe: SessionBlobProbe;
  failure: SecureStoreFailureKind | null;
}

async function probeBlob(key: string): Promise<SessionBlobProbe | SessionBlobProbeDetail> {
  if (!isSafeSecureStoreKey(key)) {
    try {
      return (await AsyncStorage.getItem(key)) !== null ? 'present' : 'absent';
    } catch {
      return 'unreadable';
    }
  }
  try {
    // Bounded retry on transient Keystore errors, mirroring readSecureWithRetry:
    // a fresh-install probe that answers 'unreadable' on a one-off Keystore hiccup
    // blocks anonymous sign-in entirely — minting is refused while the blob cannot
    // be ruled out (GOO-490). Only a retry-exhausted or non-transient failure is
    // allowed to fail closed below.
    for (let attempt = 1; ; attempt++) {
      try {
        const meta = decodeChunkMeta(
          await SecureStore.getItemAsync(chunkCountKey(key), STORE_OPTIONS),
        );
        if (meta) return 'present';
        break; // clean read, no meta — fall through to the legacy AsyncStorage check
      } catch (e) {
        if (!shouldRetrySecureGet(classifySecureStoreFailure(e), attempt)) throw e;
        addAppBreadcrumb(
          'secureStorage',
          'retrying session-blob probe after keystore error',
          { attempt },
          'warning',
        );
        await sleep(secureGetRetryDelayMs(attempt));
      }
    }
  } catch (e) {
    // Any failure to READ the secure store means we cannot rule the blob out —
    // fail closed as 'unreadable'. Only a genuine module-missing install falls
    // through: there the plaintext AsyncStorage copy is the only place a blob
    // could live, matching recoverSecureGet's fallback rule. Falling through on
    // "Keychain is unavailable" or ERR_SECURESTORE (also classified 'unavailable')
    // would read empty AsyncStorage post-migration, answer 'absent', and clear the
    // marker guarding a session that still exists.
    if (!isSecureStoreModuleMissing(e)) {
      return { probe: 'unreadable', failure: classifySecureStoreFailure(e) };
    }
  }
  try {
    return (await AsyncStorage.getItem(key)) !== null ? 'present' : 'absent';
  } catch {
    return 'unreadable';
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * readSecure with a bounded retry on transient Keystore errors (GOO-490):
 * the Android Keystore daemon recovers in milliseconds, and one failed read
 * used to become "no session" a moment before signInAnonymously minted a
 * fresh account over the top of the real one.
 */
async function readSecureWithRetry(key: string): Promise<string | null> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await readSecure(key);
    } catch (e) {
      if (!shouldRetrySecureGet(classifySecureStoreFailure(e), attempt)) throw e;
      addAppBreadcrumb('secureStorage', 'retrying secure read after keystore error', { attempt }, 'warning');
      await sleep(secureGetRetryDelayMs(attempt));
    }
  }
}

async function readSecure(key: string): Promise<string | null> {
  const meta = decodeChunkMeta(await SecureStore.getItemAsync(chunkCountKey(key), STORE_OPTIONS));
  if (!meta) return null;
  const chunks = await Promise.all(
    Array.from({ length: meta.count }, (_, index) =>
      SecureStore.getItemAsync(chunkKey(key, index), STORE_OPTIONS),
    ),
  );
  const joined = joinChunks(chunks);
  // A torn write reassembles into truncated JSON, which would throw from somewhere
  // inside the Supabase client. Reporting "no session" instead is a state it handles.
  if (joined === null || !isCompleteValue(joined, meta)) return null;
  return joined;
}

async function writeSecure(key: string, value: string): Promise<void> {
  const previous = decodeChunkMeta(await SecureStore.getItemAsync(chunkCountKey(key), STORE_OPTIONS));
  const chunks = splitIntoChunks(value);

  // The count is written LAST. A crash midway then leaves the PREVIOUS count in place;
  // the length check on read sees the mismatch and reports no session, which costs a
  // re-authentication. Writing it first would instead advertise a value that is only
  // partly there.
  for (const [index, chunk] of chunks.entries()) {
    await SecureStore.setItemAsync(chunkKey(key, index), chunk, STORE_OPTIONS);
  }
  await SecureStore.setItemAsync(
    chunkCountKey(key),
    encodeChunkMeta({ count: chunks.length, length: value.length }),
    STORE_OPTIONS,
  );

  // Shrinking from three chunks to two would otherwise strand chunk 2 — a fragment of a
  // previous session left in secure storage, which is the thing this feature exists to
  // stop happening.
  for (const stale of staleChunkKeys(key, previous?.count ?? 0, chunks.length)) {
    await deleteQuietly(stale);
  }
  logSizeOnce(key, value, chunks.length);
}

async function writeSecureWithRetry(key: string, value: string): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      await writeSecure(key, value);
      return;
    } catch (e) {
      if (!shouldRetrySecureSet(classifySecureStoreFailure(e), attempt)) throw e;
      addAppBreadcrumb('secureStorage', 'retrying secure write after keystore error', { attempt }, 'warning');
      await sleep(secureGetRetryDelayMs(attempt));
    }
  }
}

async function removeSecure(key: string): Promise<void> {
  // A count key the Keystore can no longer decrypt must not stop the removal (GOO-535). This
  // used to read it bare, so the throw skipped every delete below and left the blob in place —
  // still unreadable, so the GOO-490 gate kept refusing to mint for good, and a user who chose
  // to start fresh got the same failure back. Removal is the caller's decision already made
  // (sign-out, delete account, start fresh), so an unknown count sweeps a bounded range of
  // chunk indices instead of trusting a number it cannot read.
  //
  // The sweep is also reachable from auth-js itself, not only from our callers: its
  // `_removeSession` calls `removeItem` after a refresh fails with a non-retryable error (a
  // revoked or already-used refresh token). Deleting is right there too. The server has
  // already refused that refresh token, so the blob grants no access to anything, and an
  // anonymous account behind it cannot be recovered from it. And `removeItem` has already
  // cleared the presence marker, so leaving undecryptable chunks behind would make the probe
  // answer 'unreadable' on every later launch: the GOO-490 gate would refuse to mint forever
  // over a session that no longer exists.
  let knownChunks: string[];
  try {
    const meta = decodeChunkMeta(await SecureStore.getItemAsync(chunkCountKey(key), STORE_OPTIONS));
    knownChunks = staleChunkKeys(key, meta?.count ?? 0, 0);
  } catch (e) {
    reportSecureFailure(e, 'secureStorage.remove');
    knownChunks = unreadableBlobChunkKeys(key);
  }
  // The count goes first here, the opposite of writeSecure: an interrupted REMOVE should
  // leave the value unreadable rather than half-present. Losing it is the intent.
  await deleteQuietly(chunkCountKey(key));
  for (const stale of knownChunks) {
    await deleteQuietly(stale);
  }
}

/**
 * Move a value that predates this adapter out of AsyncStorage.
 *
 * Ordering is the whole point: write to the keychain, read it back, and only then remove
 * the plaintext copy. Removing first — or trusting the write without reading — signs out
 * every existing user if the keychain write fails for any reason, and an anonymous user
 * signed out has lost their journal, not just their session.
 *
 * Returns the value either way, so a migration that cannot complete still serves this
 * launch from the copy it could not move.
 */
async function migrateFromAsyncStorage(key: string): Promise<string | null> {
  let legacy: string | null;
  try {
    legacy = await AsyncStorage.getItem(key);
  } catch {
    return null;
  }
  if (legacy === null) return null;

  try {
    await writeSecure(key, legacy);
    if ((await readSecure(key)) !== legacy) return legacy;
    await AsyncStorage.removeItem(key);
  } catch {
    // Keep the plaintext copy. It is the only copy that is known to work, and a user
    // who cannot be migrated must still be able to open the app.
    return legacy;
  }
  return legacy;
}

/**
 * The AsyncStorage fallbacks, each guarded.
 *
 * Guarded because AsyncStorage rejects too — a full disk, a corrupt store. Leaving these
 * bare is what made the "never throws" promise above untrue: the unsafe-key early return
 * and the catch-block fallback both handed the caller a rejection from the very path that
 * was supposed to be the safety net.
 */
async function fallbackGet(key: string, reason: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'secureStorage.get', reason } });
    return null;
  }
}

async function fallbackSet(key: string, value: string, reason: string): Promise<void> {
  try {
    await AsyncStorage.setItem(key, value);
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'secureStorage.set', reason } });
  }
}

/**
 * Record a value that was just read successfully: keep it for this process, and mark that a
 * session is persisted on this install.
 *
 * It used to write the value straight back as well, to upgrade a pre-AFTER_FIRST_UNLOCK item's
 * accessibility class. That write could never do it — see STORE_OPTIONS above — so what it
 * actually cost was a full multi-chunk keychain rewrite of the session on the first successful
 * read of every cold start, on the path directly under sign-in, changing nothing that is
 * stored. Removed rather than left behind a comment explaining that it does nothing (GOO-588).
 */
function remember(key: string, value: string): void {
  memoryCache.set(key, value);
  void markSessionPresent(key, true);
}

export const secureSessionStorage = {
  async getItem(key: string): Promise<string | null> {
    if (!isSafeSecureStoreKey(key)) return fallbackGet(key, 'unsafe-key');
    try {
      const secure = await readSecureWithRetry(key);
      if (secure !== null) {
        remember(key, secure);
        return secure;
      }
      const migrated = await migrateFromAsyncStorage(key);
      if (migrated !== null) {
        memoryCache.set(key, migrated);
        // A migrated session is a persisted session: without the marker, a Keystore
        // hiccup on the NEXT launch would sail past the mint guard and orphan the
        // journal the migration just preserved (review catch on GOO-490).
        void markSessionPresent(key, true);
      }
      return migrated;
    } catch (e) {
      const kind = reportSecureFailure(e, 'secureStorage.get');
      const recovery = recoverSecureGet(kind, memoryCache.has(key));
      if (recovery === 'return-cached') return memoryCache.get(key) ?? null;
      if (recovery === 'empty') return null;
      return fallbackGet(key, 'securestore-failed');
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    if (!isSafeSecureStoreKey(key)) return fallbackSet(key, value, 'unsafe-key');
    try {
      await writeSecureWithRetry(key, value);
      memoryCache.set(key, value);
      void markSessionPresent(key, true);
    } catch (e) {
      const kind = reportSecureFailure(e, 'secureStorage.set');
      if (recoverSecureSet(kind) === 'keep-memory') {
        memoryCache.set(key, value);
        return;
      }
      await fallbackSet(key, value, 'securestore-failed');
    }
  },

  async removeItem(key: string): Promise<void> {
    memoryCache.delete(key);
    // A deliberate sign-out means "no session" is now the truth — clear the marker so
    // the next launch is allowed to mint a fresh anonymous account (GOO-490). AWAITED,
    // unlike the set-side writes: sign-out/delete-account flows call ensureSupabaseAuth
    // almost immediately, and an in-flight clear would make the mint guard refuse the
    // very first re-auth (review catch).
    await markSessionPresent(key, false);
    if (isSafeSecureStoreKey(key)) {
      try {
        await removeSecure(key);
      } catch (e) {
        reportSecureFailure(e, 'secureStorage.remove');
      }
    }
    // Always clear the legacy copy too, safe key or not. A sign-out must not leave a
    // readable session behind in the store this migration is moving away from.
    try {
      await AsyncStorage.removeItem(key);
    } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'secureStorage.remove', reason: 'asyncstorage' } });
    }
  },
};
