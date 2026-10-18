import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import { chunkCountKey, decodeChunkMeta, isSafeSecureStoreKey } from '../services/secureSessionChunks';
import {
  SESSION_KEYCHAIN_ACCESSIBILITY,
  classifySecureStoreFailure,
  isSecureStoreModuleMissing,
  retrySecureStoreOperation,
  sessionPresenceKey,
  shouldRetrySecureGet,
  type SecureStoreFailureKind,
  type SessionBlobProbe,
} from '../services/secureStoreAccess';
import { addAppBreadcrumb } from '../services/sentry';

/**
 * WHEN_UNLOCKED (SecureStore's default) is unreadable from the background —
 * GOODPARTS-IOS-17, every event `in_foreground: false`. AFTER_FIRST_UNLOCK is
 * the class Expo documents for locked-device reads. Applied at write time.
 *
 * IT DOES NOT UPGRADE AN EXISTING ITEM. `expo-secure-store@57.0.1`'s `set()` puts
 * `kSecAttrAccessible` only into the `SecItemAdd` query; duplicate items fall
 * through to `SecItemUpdate`, whose dictionary contains only the new value. An
 * item written before the fix therefore keeps `WhenUnlocked` for that install.
 *
 * GOO-588 uses a v2 key namespace to force a new `SecItemAdd`. Reads migrate v1
 * only after writing and verifying v2; removals cover both namespaces. See
 * [decision 035](../../context/decisions/035-secure-session-accessibility-migration.md)
 * for the affected cohort and the write-verify-delete ordering.
 */
export const SESSION_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore[SESSION_KEYCHAIN_ACCESSIBILITY],
};

/**
 * Best-effort non-secret marker: "a session was persisted on this install" (GOO-490).
 * The write is returned so ordering-sensitive callers can await it; ordinary storage
 * reads and writes deliberately fire-and-forget because the marker is advisory.
 */
export function markSessionPresent(key: string, present: boolean): Promise<void> {
  const marker = sessionPresenceKey(key);
  return (present ? AsyncStorage.setItem(marker, '1') : AsyncStorage.removeItem(marker)).catch(
    () => {
      /* the marker is advisory; losing it degrades to the old behaviour */
    },
  );
}

/**
 * Whether a session was persisted on this install (GOO-490). A storage read that says
 * "nothing" while this says "present" means UNREADABLE, not absent.
 */
export async function hasPersistedSessionMarker(key: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(sessionPresenceKey(key))) === '1';
  } catch {
    return false;
  }
}

/** Clear the advisory marker after confirming the session blob is gone. */
export async function clearSessionMarker(key: string): Promise<void> {
  await markSessionPresent(key, false);
}

/** Whether any session bytes remain in secure or legacy storage (GOO-490). */
export async function probePersistedSessionBlob(key: string): Promise<SessionBlobProbe> {
  return (await probePersistedSessionBlobDetail(key)).probe;
}

/**
 * The probe, plus the secure-store failure behind an unreadable answer. The failure kind
 * tells the auth gate whether the refusal counts toward a fresh-start offer; it never
 * changes the fail-closed decision itself.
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
    // Bounded retry on transient Keystore errors: a one-off hiccup must not block
    // anonymous sign-in when a retry can establish whether the session exists.
    const meta = await retrySecureStoreOperation(
      async () => {
        for (const version of [2, 1] as const) {
          const found = decodeChunkMeta(
            await SecureStore.getItemAsync(chunkCountKey(key, version), SESSION_STORE_OPTIONS),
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
  } catch (error) {
    // A secure-store read failure means we cannot rule the blob out. Only a genuinely
    // missing module falls through to the legacy plaintext copy.
    if (!isSecureStoreModuleMissing(error)) {
      return { probe: 'unreadable', failure: classifySecureStoreFailure(error) };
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
