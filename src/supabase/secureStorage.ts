import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import * as SecureStore from 'expo-secure-store';

import {
  chunkCountKey,
  chunkKey,
  chunkKeysForRemoval,
  decodeChunkMeta,
  encodeChunkMeta,
  exceedsSweepableChunkBound,
  isCompleteValue,
  isSafeSecureStoreKey,
  joinChunks,
  readChunkMeta,
  splitIntoChunks,
  staleChunkKeys,
  utf8ByteLength,
  MAX_SWEEPABLE_SESSION_CHUNKS,
} from '../services/secureSessionChunks';
import {
  SESSION_KEYCHAIN_ACCESSIBILITY,
  classifySecureStoreFailure,
  isSecureStoreModuleMissing,
  parseRecordedChunkCount,
  recordedChunkCountAfterWrite,
  recoverSecureGet,
  recoverSecureSet,
  retrySecureStoreOperation,
  sessionChunkCountKey,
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
 * GOO-588 uses a v2 key namespace to force a new SecItemAdd. Reads migrate v1
 * only after writing and verifying v2; removals cover both namespaces.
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
 * The non-secret record of how many chunk keys this install's session occupies (GOO-535).
 *
 * Removal cannot ask the keychain when the keychain is the thing that will not decrypt, so the
 * count is mirrored here — in AsyncStorage, beside the presence marker, holding an integer and
 * never a token. Advisory like the marker: a lost write only sends removal back to the bounded
 * sweep, which is what installs that wrote their session before this change get anyway.
 */
async function readRecordedChunkCount(key: string): Promise<number | null> {
  try {
    return parseRecordedChunkCount(await AsyncStorage.getItem(sessionChunkCountKey(key)));
  } catch {
    return null;
  }
}

/**
 * Record the count BEFORE the chunks are written, as a high-water mark.
 *
 * Before, not after, and that ordering is the whole value of the record: a write interrupted
 * between chunk 2 and the count key must leave a record that over-counts, because an
 * over-count costs a no-op delete while an under-count strands a chunk the next removal never
 * looks at. A high-water mark also covers a failed shrink, whose orphan the keychain's own
 * (now smaller) count would disown.
 */
async function recordChunkCount(key: string, count: number): Promise<void> {
  try {
    const next = recordedChunkCountAfterWrite(await readRecordedChunkCount(key), count);
    await AsyncStorage.setItem(sessionChunkCountKey(key), String(next));
  } catch {
    /* advisory: removal falls back to the bounded sweep */
  }
}

/** Drop the record, once the blob it describes is confirmed gone. */
async function forgetChunkCount(key: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(sessionChunkCountKey(key));
  } catch {
    /* advisory: a stale record only widens the next removal's range */
  }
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
    const meta = await retrySecureStoreOperation(
      async () => {
        for (const version of [2, 1] as const) {
          const found = decodeChunkMeta(
            await SecureStore.getItemAsync(chunkCountKey(key, version), STORE_OPTIONS),
          );
          if (found) return found;
        }
        return null;
      },
      {
        shouldRetry: shouldRetrySecureGet,
        onRetry: (attempt) => addAppBreadcrumb(
          'secureStorage',
          'retrying session-blob probe after keystore error',
          { attempt },
          'warning',
        ),
        wait: sleep,
      },
    );
    if (meta) return 'present';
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
  return retrySecureStoreOperation(() => readSecure(key), {
    shouldRetry: shouldRetrySecureGet,
    onRetry: (attempt) => addAppBreadcrumb(
      'secureStorage',
      'retrying secure read after keystore error',
      { attempt },
      'warning',
    ),
    wait: sleep,
  });
}

async function readSecure(key: string): Promise<string | null> {
  let current: string | null;
  try {
    current = await readSecureVersion(key, 2);
  } catch (currentError) {
    try {
      const legacy = await readSecureVersion(key, 1);
      if (legacy !== null) return legacy;
    } catch {
      // Preserve the v2 failure when neither namespace can be read.
    }
    throw currentError;
  }
  if (current !== null) {
    // Finish cleanup if an earlier migration wrote and verified v2 but stopped before
    // removing v1. The verified current copy remains usable if this cleanup is refused.
    try {
      const legacyCount = await SecureStore.getItemAsync(chunkCountKey(key, 1), STORE_OPTIONS);
      if (legacyCount !== null) {
        await removeSecureVersion(key, 1);
      }
    } catch {
      /* v2 is already the verified session */
    }
    return current;
  }

  const legacy = await readSecureVersion(key, 1);
  if (legacy === null) return null;

  try {
    await writeSecureWithRetry(key, legacy);
    if ((await readSecureVersion(key, 2)) === legacy) await removeSecureVersion(key, 1);
  } catch {
    // The legacy item remains the known-good copy if the new key cannot be verified.
  }
  return legacy;
}

async function readSecureVersion(key: string, version: 1 | 2): Promise<string | null> {
  const meta = decodeChunkMeta(await SecureStore.getItemAsync(chunkCountKey(key, version), STORE_OPTIONS));
  if (!meta) return null;
  const chunks = await Promise.all(
    Array.from({ length: meta.count }, (_, index) =>
      SecureStore.getItemAsync(chunkKey(key, index, version), STORE_OPTIONS),
    ),
  );
  const joined = joinChunks(chunks);
  // A torn write reassembles into truncated JSON, which would throw from somewhere
  // inside the Supabase client. Reporting "no session" instead is a state it handles.
  if (joined === null || !isCompleteValue(joined, meta)) return null;
  return joined;
}

async function writeSecure(key: string, value: string, version: 1 | 2 = 2): Promise<void> {
  const previous = decodeChunkMeta(await SecureStore.getItemAsync(chunkCountKey(key, version), STORE_OPTIONS));
  const chunks = splitIntoChunks(value);

  // splitIntoChunks has no maximum, so a value can in principle need more pieces than the
  // removal sweep's bound accounts for, and those extra chunks would survive a removal that
  // could not read the count (Copilot, secureSessionChunks.ts ~154). The guard REPORTS rather
  // than refuses: throwing here fails the write of a session this adapter promises never to
  // lose, and truncating stores a value that cannot be parsed back — both trade a real session
  // for a hypothetical fragment. The non-secret record below makes the removal exact anyway;
  // this is the signal to raise MAX_SWEEPABLE_SESSION_CHUNKS before the fallback sweep matters.
  if (exceedsSweepableChunkBound(chunks.length)) {
    Sentry.captureMessage('secure session exceeds the sweepable chunk bound', {
      level: 'warning',
      tags: { flow: 'secureStorage.set' },
      extra: { chunks: chunks.length, bound: MAX_SWEEPABLE_SESSION_CHUNKS, bytes: utf8ByteLength(value) },
    });
  }
  // Recorded before the first chunk lands, so an interrupted write leaves a record that
  // over-counts rather than one that under-counts. See recordChunkCount.
  await recordChunkCount(key, chunks.length);

  // The count is written LAST. A crash midway then leaves the PREVIOUS count in place;
  // the length check on read sees the mismatch and reports no session, which costs a
  // re-authentication. Writing it first would instead advertise a value that is only
  // partly there.
  for (const [index, chunk] of chunks.entries()) {
    await SecureStore.setItemAsync(chunkKey(key, index, version), chunk, STORE_OPTIONS);
  }
  await SecureStore.setItemAsync(
    chunkCountKey(key, version),
    encodeChunkMeta({ count: chunks.length, length: value.length }),
    STORE_OPTIONS,
  );

  // Shrinking from three chunks to two would otherwise strand chunk 2 — a fragment of a
  // previous session left in secure storage, which is the thing this feature exists to
  // stop happening.
  for (const stale of staleChunkKeys(key, previous?.count ?? 0, chunks.length, version)) {
    await deleteQuietly(stale);
  }
  logSizeOnce(key, value, chunks.length);
}

async function writeSecureWithRetry(key: string, value: string): Promise<void> {
  await retrySecureStoreOperation(() => writeSecure(key, value), {
    shouldRetry: shouldRetrySecureSet,
    onRetry: (attempt) => addAppBreadcrumb(
      'secureStorage',
      'retrying secure write after keystore error',
      { attempt },
      'warning',
    ),
    wait: sleep,
  });
}

async function removeSecure(key: string): Promise<void> {
  // A count key the Keystore can no longer decrypt must not stop the removal (GOO-535). This
  // used to read it bare, so the throw skipped every delete below and left the blob in place —
  // still unreadable, so the GOO-490 gate kept refusing to mint for good, and a user who chose
  // to start fresh got the same failure back. Removal is the caller's decision already made
  // (sign-out, delete account, start fresh), so an unknown count consults the non-secret
  // record, and only sweeps a bounded range of indices when there is no record either.
  //
  // The sweep is also reachable from auth-js itself, not only from our callers: its
  // `_removeSession` calls `removeItem` after a refresh fails with a non-retryable error (a
  // revoked or already-used refresh token). Deleting is right there too. The server has
  // already refused that refresh token, so the blob grants no access to anything, and an
  // anonymous account behind it cannot be recovered from it.
  const recordedCount = await readRecordedChunkCount(key);
  const versions = [2, 1] as const;
  const chunksByVersion = await Promise.all(
    versions.map(async (version) => ({
      version,
      keys: chunkKeysForRemoval(
        key,
        await readableChunkCount(key, version),
        recordedCount,
        version,
      ),
    })),
  );
  const chunkKeys = chunksByVersion.flatMap(({ keys }) => keys);

  // CHUNKS FIRST, count key last — the opposite of what this did before (Copilot,
  // secureStorage.ts ~371). deleteQuietly swallows a per-chunk failure, and with the count key
  // already gone the next probe answers 'absent', the marker is cleared, and a fresh anonymous
  // session is minted over the fragments that are still there. So each chunk delete is checked,
  // and the first failure stops the removal with the count key still in place: the probe keeps
  // answering 'present', the GOO-490 gate keeps refusing, and the user is offered the way out
  // again instead of a second account.
  for (const [index, stale] of chunkKeys.entries()) {
    try {
      await SecureStore.deleteItemAsync(stale, STORE_OPTIONS);
    } catch (e) {
      // No key names and no values: the index and the count are the whole story.
      Sentry.captureMessage('secure session blob only partly removed', {
        level: 'warning',
        tags: { flow: 'secureStorage.remove' },
        extra: { index, chunks: chunkKeys.length, originalMessage: toError(e).message },
      });
      throw e;
    }
  }
  for (const version of versions) await deleteQuietly(chunkCountKey(key, version));
  await forgetChunkCount(key);
}

async function removeSecureVersion(key: string, version: 1 | 2): Promise<void> {
  const keys = chunkKeysForRemoval(
    key,
    await readableChunkCount(key, version),
    await readRecordedChunkCount(key),
    version,
  );
  for (const chunk of keys) await SecureStore.deleteItemAsync(chunk, STORE_OPTIONS);
  await deleteQuietly(chunkCountKey(key, version));
}

/**
 * The chunk count the keychain itself can state, or null when it cannot state one.
 *
 * Unreadable, corrupt and absent all answer null, and that is deliberate: `decodeChunkMeta`
 * collapsed corrupt into "zero chunks", which built an empty known-chunk list and deleted only
 * the `.chunks` key, leaving every chunk behind (Copilot, secureStorage.ts ~362). Null sends
 * removal to the non-secret record, and then to the bounded sweep.
 */
async function readableChunkCount(key: string, version: 1 | 2): Promise<number | null> {
  let read: ReturnType<typeof readChunkMeta>;
  try {
    read = readChunkMeta(await SecureStore.getItemAsync(chunkCountKey(key, version), STORE_OPTIONS));
  } catch (e) {
    reportSecureFailure(e, 'secureStorage.remove');
    return null;
  }
  return read.kind === 'meta' ? read.meta.count : null;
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
    let blobGone = true;
    if (isSafeSecureStoreKey(key)) {
      try {
        await removeSecure(key);
      } catch (e) {
        reportSecureFailure(e, 'secureStorage.remove');
        blobGone = false;
      }
    }
    // Always clear the legacy copy too, safe key or not. A sign-out must not leave a
    // readable session behind in the store this migration is moving away from.
    try {
      await AsyncStorage.removeItem(key);
    } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'secureStorage.remove', reason: 'asyncstorage' } });
    }
    // The marker clear comes LAST, and only when the blob is confirmed gone. A deliberate
    // sign-out means "no session" is now the truth, so the next launch may mint a fresh
    // anonymous account (GOO-490) — but marker-absent over a half-removed blob is exactly the
    // mint-a-second-user path that guard exists for, so a partial removal keeps the marker and
    // the count key and lets the gate refuse again. Still AWAITED: sign-out/delete-account
    // flows call ensureSupabaseAuth almost immediately, and an in-flight clear would make the
    // mint guard refuse the very first re-auth (review catch on GOO-490).
    if (blobGone) await markSessionPresent(key, false);
  },
};
