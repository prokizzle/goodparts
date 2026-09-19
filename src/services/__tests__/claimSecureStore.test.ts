import {
  CLAIM_STORAGE_DEADLINE_MS,
  CLAIM_STORE_OPTIONS,
  createClaimSecureStore,
  type NativeSecureStore,
} from '../claimSecureStore';

// The jest.mock below provides:
// 1. AFTER_FIRST_UNLOCK constant for CLAIM_STORE_OPTIONS evaluation
// 2. A default NativeSecureStore implementation (setItemAsync/getItemAsync/deleteItemAsync)
//    backed by a Map, so tests that call createClaimSecureStore() with no `native` argument
//    exercise the default parameter and use this implementation
jest.mock('expo-secure-store', () => {
  const data = new Map<string, string>();
  return {
    AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
    setItemAsync: jest.fn(async (k: string, v: string) => {
      data.set(k, v);
    }),
    getItemAsync: jest.fn(async (k: string) => data.get(k) ?? null),
    deleteItemAsync: jest.fn(async (k: string) => {
      data.delete(k);
    }),
  };
});

const KEY = 'goodparts.pendingMergeClaims.v1';

function fakeNative(over: Partial<NativeSecureStore> = {}): NativeSecureStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    setItemAsync: jest.fn(async (k: string, v: string) => {
      data.set(k, v);
    }),
    getItemAsync: jest.fn(async (k: string) => data.get(k) ?? null),
    deleteItemAsync: jest.fn(async (k: string) => {
      data.delete(k);
    }),
    ...over,
  };
}

const never = () => new Promise<never>(() => {});

afterEach(() => {
  jest.useRealTimers();
});

describe('write', () => {
  it('is durable when SecureStore returns the value it was given', async () => {
    const native = fakeNative();
    const onFailure = jest.fn();
    await expect(createClaimSecureStore(native, 1000, onFailure).write(KEY, 'v')).resolves.toBe('durable');
    expect(native.setItemAsync).toHaveBeenCalledWith(KEY, 'v', CLAIM_STORE_OPTIONS);
    expect(native.getItemAsync).toHaveBeenCalledWith(KEY, CLAIM_STORE_OPTIONS);
    expect(onFailure).not.toHaveBeenCalled();
  });

  it('is not durable when the read-back differs', async () => {
    const native = fakeNative({ setItemAsync: jest.fn(async () => {}) });
    const onFailure = jest.fn();
    await expect(createClaimSecureStore(native, 1000, onFailure).write(KEY, 'v')).resolves.toBe('not-durable');
    expect(onFailure).toHaveBeenCalledWith('write', 'mismatch');
  });

  it('is not durable when the set throws', async () => {
    const native = fakeNative({ setItemAsync: jest.fn(async () => { throw new Error('keystore'); }) });
    const onFailure = jest.fn();
    await expect(createClaimSecureStore(native, 1000, onFailure).write(KEY, 'v')).resolves.toBe('not-durable');
    expect(onFailure).toHaveBeenCalledWith('write', 'threw');
    expect(native.getItemAsync).not.toHaveBeenCalled();
  });

  it('is not durable when the read-back throws', async () => {
    const native = fakeNative({ getItemAsync: jest.fn(async () => { throw new Error('locked'); }) });
    const onFailure = jest.fn();
    await expect(createClaimSecureStore(native, 1000, onFailure).write(KEY, 'v')).resolves.toBe('not-durable');
    expect(onFailure).toHaveBeenCalledWith('write', 'threw');
  });

  it('is not durable when the set never settles', async () => {
    jest.useFakeTimers();
    const native = fakeNative({ setItemAsync: jest.fn(never) });
    const onFailure = jest.fn();
    const pending = createClaimSecureStore(native, 1000, onFailure).write(KEY, 'v');
    await jest.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toBe('not-durable');
    expect(onFailure).toHaveBeenCalledWith('write', 'timeout');
  });

  it('is not durable when the read-back never settles', async () => {
    jest.useFakeTimers();
    const native = fakeNative({ getItemAsync: jest.fn(never) });
    const onFailure = jest.fn();
    const pending = createClaimSecureStore(native, 1000, onFailure).write(KEY, 'v');
    await jest.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toBe('not-durable');
    expect(onFailure).toHaveBeenCalledWith('write', 'timeout');
  });
});

describe('read', () => {
  it('returns the stored value, or null when nothing is stored', async () => {
    const native = fakeNative();
    native.data.set(KEY, 'v');
    const store = createClaimSecureStore(native, 1000);
    await expect(store.read(KEY)).resolves.toEqual({ ok: true, value: 'v' });
    await expect(store.read('other')).resolves.toEqual({ ok: true, value: null });
  });

  it('fails, rather than answering, when the get throws', async () => {
    const native = fakeNative({ getItemAsync: jest.fn(async () => { throw new Error('locked'); }) });
    const onFailure = jest.fn();
    await expect(createClaimSecureStore(native, 1000, onFailure).read(KEY)).resolves.toEqual({ ok: false });
    expect(onFailure).toHaveBeenCalledWith('read', 'threw');
  });

  it('fails when the get never settles', async () => {
    jest.useFakeTimers();
    const native = fakeNative({ getItemAsync: jest.fn(never) });
    const onFailure = jest.fn();
    const pending = createClaimSecureStore(native, 1000, onFailure).read(KEY);
    await jest.advanceTimersByTimeAsync(1000);
    await expect(pending).resolves.toEqual({ ok: false });
    expect(onFailure).toHaveBeenCalledWith('read', 'timeout');
  });
});

describe('remove', () => {
  it('is durable once the read-back finds nothing', async () => {
    const native = fakeNative();
    native.data.set(KEY, 'v');
    await expect(createClaimSecureStore(native, 1000).remove(KEY)).resolves.toBe('durable');
    expect(native.deleteItemAsync).toHaveBeenCalledWith(KEY, CLAIM_STORE_OPTIONS);
  });

  it('is not durable when the value is still there', async () => {
    const native = fakeNative({ deleteItemAsync: jest.fn(async () => {}) });
    native.data.set(KEY, 'v');
    const onFailure = jest.fn();
    await expect(createClaimSecureStore(native, 1000, onFailure).remove(KEY)).resolves.toBe('not-durable');
    expect(onFailure).toHaveBeenCalledWith('remove', 'mismatch');
  });

  it('is not durable when the delete throws', async () => {
    const native = fakeNative({ deleteItemAsync: jest.fn(async () => { throw new Error('keystore'); }) });
    const onFailure = jest.fn();
    await expect(createClaimSecureStore(native, 1000, onFailure).remove(KEY)).resolves.toBe('not-durable');
    expect(onFailure).toHaveBeenCalledWith('remove', 'threw');
  });

  it('is not durable when the read-back throws', async () => {
    const native = fakeNative({ getItemAsync: jest.fn(async () => { throw new Error('locked'); }) });
    const onFailure = jest.fn();
    await expect(createClaimSecureStore(native, 1000, onFailure).remove(KEY)).resolves.toBe('not-durable');
    expect(onFailure).toHaveBeenCalledWith('remove', 'threw');
  });
});

describe('defaults', () => {
  it('bounds every call by CLAIM_STORAGE_DEADLINE_MS and reports nowhere by default', async () => {
    jest.useFakeTimers();
    const native = fakeNative({ getItemAsync: jest.fn(never) });
    const pending = createClaimSecureStore(native).read(KEY);
    await jest.advanceTimersByTimeAsync(CLAIM_STORAGE_DEADLINE_MS - 1);
    let settled = false;
    void pending.then(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ ok: false });
  });

  it('uses expo-secure-store as default native and CLAIM_STORAGE_DEADLINE_MS as default deadline', async () => {
    // This test exercises the default parameters: native = SecureStore, deadlineMs = CLAIM_STORAGE_DEADLINE_MS
    // The jest.mock provides a Map-backed implementation of SecureStore
    const store = createClaimSecureStore();
    await expect(store.write(KEY, 'v')).resolves.toBe('durable');
    await expect(store.read(KEY)).resolves.toEqual({ ok: true, value: 'v' });
    await expect(store.remove(KEY)).resolves.toBe('durable');
    await expect(store.read(KEY)).resolves.toEqual({ ok: true, value: null });
  });
});
