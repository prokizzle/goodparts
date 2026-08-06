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
  utf8ByteLength,
} from '../services/secureSessionChunks';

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
 *  - **Throw.** Every path degrades to AsyncStorage, and the fallback is itself guarded,
 *    so no method here rejects. This adapter sits directly under sign-in; a throw is an
 *    app that cannot authenticate, which is worse than a secret stored the way it was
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
    await SecureStore.deleteItemAsync(key);
  } catch {
    /* nothing to remove, or the platform refused — either way there is nothing to do */
  }
}

async function readSecure(key: string): Promise<string | null> {
  const meta = decodeChunkMeta(await SecureStore.getItemAsync(chunkCountKey(key)));
  if (!meta) return null;
  const chunks = await Promise.all(
    Array.from({ length: meta.count }, (_, index) => SecureStore.getItemAsync(chunkKey(key, index))),
  );
  const joined = joinChunks(chunks);
  // A torn write reassembles into truncated JSON, which would throw from somewhere
  // inside the Supabase client. Reporting "no session" instead is a state it handles.
  if (joined === null || !isCompleteValue(joined, meta)) return null;
  return joined;
}

async function writeSecure(key: string, value: string): Promise<void> {
  const previous = decodeChunkMeta(await SecureStore.getItemAsync(chunkCountKey(key)));
  const chunks = splitIntoChunks(value);

  // The count is written LAST. A crash midway then leaves the PREVIOUS count in place;
  // the length check on read sees the mismatch and reports no session, which costs a
  // re-authentication. Writing it first would instead advertise a value that is only
  // partly there.
  for (const [index, chunk] of chunks.entries()) {
    await SecureStore.setItemAsync(chunkKey(key, index), chunk);
  }
  await SecureStore.setItemAsync(
    chunkCountKey(key),
    encodeChunkMeta({ count: chunks.length, length: value.length }),
  );

  // Shrinking from three chunks to two would otherwise strand chunk 2 — a fragment of a
  // previous session left in secure storage, which is the thing this feature exists to
  // stop happening.
  for (const stale of staleChunkKeys(key, previous?.count ?? 0, chunks.length)) {
    await deleteQuietly(stale);
  }
  logSizeOnce(key, value, chunks.length);
}

async function removeSecure(key: string): Promise<void> {
  const meta = decodeChunkMeta(await SecureStore.getItemAsync(chunkCountKey(key)));
  // The count goes first here, the opposite of writeSecure: an interrupted REMOVE should
  // leave the value unreadable rather than half-present. Losing it is the intent.
  await deleteQuietly(chunkCountKey(key));
  for (const stale of staleChunkKeys(key, meta?.count ?? 0, 0)) {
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

export const secureSessionStorage = {
  async getItem(key: string): Promise<string | null> {
    if (!isSafeSecureStoreKey(key)) return fallbackGet(key, 'unsafe-key');
    try {
      const secure = await readSecure(key);
      if (secure !== null) return secure;
      return await migrateFromAsyncStorage(key);
    } catch (e) {
      // SecureStore unavailable (an older build, a device with no keychain access).
      // Fall back rather than fail sign-in — but say so, because silently reverting to
      // plaintext storage is the thing this file exists to stop.
      Sentry.captureException(e, { tags: { flow: 'secureStorage.get', reason: 'securestore-failed' } });
      return fallbackGet(key, 'securestore-failed');
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    if (!isSafeSecureStoreKey(key)) return fallbackSet(key, value, 'unsafe-key');
    try {
      await writeSecure(key, value);
    } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'secureStorage.set', reason: 'securestore-failed' } });
      await fallbackSet(key, value, 'securestore-failed');
    }
  },

  async removeItem(key: string): Promise<void> {
    if (isSafeSecureStoreKey(key)) {
      try {
        await removeSecure(key);
      } catch (e) {
        Sentry.captureException(e, { tags: { flow: 'secureStorage.remove' } });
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
