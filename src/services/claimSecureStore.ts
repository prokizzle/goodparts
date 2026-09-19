/**
 * SecureStore for merge claims, where a write either reached the keychain or did not (GOO-582).
 *
 * The session adapter (supabase/secureStorage.ts) never throws, because it sits under sign-in: a
 * failed write lands in a memory cache or AsyncStorage and a later read serves that copy. That is
 * right for the session and wrong for merge claims, where a sign-in may only proceed once its claim
 * is on disk. So this module talks to SecureStore directly: every write is read back through
 * SecureStore itself, every call is bounded by a deadline, and anything short of a confirmed value
 * is reported as not durable. There is no cache and no fallback.
 *
 * A deadline does not cancel the native call; it stops the caller, and the claim gate it holds,
 * from waiting on it. The late-write safety this depends on — that a call abandoned at its deadline
 * cannot go on to overwrite a later, unrelated write once the caller has stopped waiting on it —
 * rests on expo-secure-store's native calls completing in the order they were issued. On iOS, every
 * Expo AsyncFunction without `runOnQueue` goes through one serial dispatch queue; on Android, through
 * one HandlerThread dispatcher. Either way there is one worker, so a call that is still running past
 * its deadline blocks every call issued after it rather than racing ahead of them, and a later call
 * this module issues waits behind it and times out too.
 */
import * as SecureStore from 'expo-secure-store';
import { SESSION_KEYCHAIN_ACCESSIBILITY } from './secureStoreAccess';

export type DurableWrite = 'durable' | 'not-durable';
export type ClaimRead = { readonly ok: true; readonly value: string | null } | { readonly ok: false };
export type ClaimStorageOp = 'write' | 'read' | 'remove';
export type ClaimStorageFailure = 'threw' | 'timeout' | 'mismatch';

export interface NativeSecureStore {
  setItemAsync(key: string, value: string, options?: SecureStore.SecureStoreOptions): Promise<void>;
  getItemAsync(key: string, options?: SecureStore.SecureStoreOptions): Promise<string | null>;
  deleteItemAsync(key: string, options?: SecureStore.SecureStoreOptions): Promise<void>;
}

export interface ClaimSecureStore {
  write(key: string, value: string): Promise<DurableWrite>;
  read(key: string): Promise<ClaimRead>;
  remove(key: string): Promise<DurableWrite>;
}

/**
 * The bound on one native call. A write is a set plus a read-back, so up to twice this; a mint's
 * load and save together stay well inside the 20 s sign-in step (SIGN_IN_STEP_TIMEOUT_MS).
 */
export const CLAIM_STORAGE_DEADLINE_MS = 4_000;

/** The session's keychain class, built from the shared constant (secureStoreOptionsContract.test.ts). */
export const CLAIM_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore[SESSION_KEYCHAIN_ACCESSIBILITY],
};

// Sentinel value for deadline timeout
type TimedOutType = { readonly __timedOut: true };
const TIMED_OUT: TimedOutType = { __timedOut: true };

async function withDeadline<T>(ms: number, work: () => Promise<T>): Promise<T | TimedOutType> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<TimedOutType>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
  });
  try {
    return await Promise.race([Promise.resolve().then(work), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

type RawRead = { ok: true; value: string | null } | { ok: false; failure: ClaimStorageFailure };

export function createClaimSecureStore(
  native: NativeSecureStore = SecureStore,
  deadlineMs: number = CLAIM_STORAGE_DEADLINE_MS,
  onFailure: (op: ClaimStorageOp, failure: ClaimStorageFailure) => void = () => {},
): ClaimSecureStore {
  async function readRaw(key: string): Promise<RawRead> {
    try {
      const got = await withDeadline(deadlineMs, () => native.getItemAsync(key, CLAIM_STORE_OPTIONS));
      if (got === TIMED_OUT) {
        return { ok: false, failure: 'timeout' };
      }
      return { ok: true, value: got as string | null };
    } catch {
      return { ok: false, failure: 'threw' };
    }
  }

  async function run(work: () => Promise<void>): Promise<ClaimStorageFailure | null> {
    try {
      const result = await withDeadline(deadlineMs, work);
      if (result === TIMED_OUT) {
        return 'timeout';
      }
      return null;
    } catch {
      return 'threw';
    }
  }

  async function confirm(op: ClaimStorageOp, key: string, expected: string | null): Promise<DurableWrite> {
    const back = await readRaw(key);
    if (!back.ok) {
      onFailure(op, back.failure);
      return 'not-durable';
    }
    if (back.value !== expected) {
      onFailure(op, 'mismatch');
      return 'not-durable';
    }
    return 'durable';
  }

  return {
    async write(key, value) {
      const failed = await run(() => native.setItemAsync(key, value, CLAIM_STORE_OPTIONS));
      if (failed) {
        onFailure('write', failed);
        return 'not-durable';
      }
      return confirm('write', key, value);
    },
    async read(key) {
      const got = await readRaw(key);
      if (!got.ok) {
        onFailure('read', got.failure);
        return { ok: false };
      }
      return { ok: true, value: got.value };
    },
    async remove(key) {
      const failed = await run(() => native.deleteItemAsync(key, CLAIM_STORE_OPTIONS));
      if (failed) {
        onFailure('remove', failed);
        return 'not-durable';
      }
      return confirm('remove', key, null);
    },
  };
}
