/**
 * The unreadable-session escape through the real bootstrap (GOO-535).
 *
 * `config.ts` and `secureStorage.ts` are outside the coverage gate, so these drive the real
 * `ensureSupabaseAuth` / `startFreshSession` over the real session storage adapter. Only the edges
 * are faked: expo-secure-store and AsyncStorage as in-memory maps, and a Supabase client whose
 * auth reads and writes the session through the storage adapter it was given, as supabase-js does.
 * A new process launch is a fresh `jest.isolateModules` require; the maps outlive it, as the
 * device's storage does.
 */

const URL_REF = 'abcref';
const SESSION_KEY = `sb-${URL_REF}-auth-token`;
const COUNT_KEY = 'goodparts.sessionUnreadableLaunches';
const MARKER_KEY = `goodparts.sessionPresent.${SESSION_KEY}`;
const CHUNK_COUNT_KEY = `goodparts.sessionChunkCount.${SESSION_KEY}`;

/** Native SecureStore contents. */
const mockSecure = new Map<string, string>();
/** SecureStore keys whose value cannot be decrypted: a get throws until the key is deleted. */
const mockPoisoned = new Set<string>();
/** SecureStore keys whose delete throws, as a Keystore that will not let the item go. */
const mockUndeletable = new Set<string>();
/** SecureStore keys whose new value cannot be written. */
const mockUnwritable = new Set<string>();
/** AsyncStorage contents. */
const mockAsync = new Map<string, string>();
const mockAsyncReadFailures = new Set<string>();
const mockAsyncWriteFailures = new Set<string>();
const mockAsyncRemoveFailures = new Set<string>();
const mockSecureReadFailures = new Map<string, Error>();
/** What a poisoned get throws. The default is not a Keystore signature, so no retry sleeps. */
const mockPoisonMessage = { value: 'DecryptException: cipher rejected the stored value' };
/** Every storage mutation and sign-in, in order. */
const mockOrder: string[] = [];
const mockSignInAnonymously = jest.fn();
const mockCaptureMessage = jest.fn();

jest.mock('react-native-url-polyfill/auto', () => ({}));
jest.mock('@sentry/react-native', () => ({
  captureException: jest.fn(),
  captureMessage: (...args: unknown[]) => mockCaptureMessage(...args),
}));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: jest.fn() }));
jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
  getItemAsync: async (key: string) => {
    mockOrder.push(`secure get ${key}`);
    if (mockSecureReadFailures.has(key)) throw mockSecureReadFailures.get(key);
    if (mockPoisoned.has(key)) throw new Error(mockPoisonMessage.value);
    return mockSecure.get(key) ?? null;
  },
  setItemAsync: async (key: string, value: string) => {
    mockOrder.push(`secure set ${key}`);
    if (mockUnwritable.has(key)) throw new Error('SecureStore write refused');
    mockPoisoned.delete(key);
    mockSecure.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    if (mockUndeletable.has(key)) throw new Error('DecryptException: delete refused');
    mockOrder.push(`secure delete ${key}`);
    mockPoisoned.delete(key);
    mockSecure.delete(key);
  },
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => {
      if (mockAsyncReadFailures.has(key)) throw new Error('AsyncStorage read failed');
      return mockAsync.get(key) ?? null;
    },
    setItem: async (key: string, value: string) => {
      if (mockAsyncWriteFailures.has(key)) throw new Error('AsyncStorage write failed');
      mockOrder.push(`async set ${key}=${value}`);
      mockAsync.set(key, value);
    },
    removeItem: async (key: string) => {
      if (mockAsyncRemoveFailures.has(key)) throw new Error('AsyncStorage remove failed');
      mockOrder.push(`async remove ${key}`);
      mockAsync.delete(key);
    },
  },
}));
jest.mock('@supabase/supabase-js', () => ({
  createClient: (
    _url: string,
    _key: string,
    options: { auth: { storage: { getItem(k: string): Promise<string | null>; setItem(k: string, v: string): Promise<void> } } },
  ) => {
    const storage = options.auth.storage;
    return {
      auth: {
        getSession: async () => {
          const raw = await storage.getItem(`sb-abcref-auth-token`);
          // Like auth-js, a stored value that is not a valid session reads as no session.
          let session: { user?: { id: string } } | null = null;
          try {
            session = raw ? JSON.parse(raw) : null;
          } catch {
            session = null;
          }
          return { data: { session: session?.user ? session : null }, error: null };
        },
        signInAnonymously: async () => {
          const id = mockSignInAnonymously();
          mockOrder.push(`signInAnonymously ${id}`);
          // A real network round trip: lets a second caller arrive while this one is in flight.
          await new Promise((resolve) => setTimeout(resolve, 5));
          await storage.setItem(`sb-abcref-auth-token`, JSON.stringify({ user: { id } }));
          return { data: { user: { id } }, error: null };
        },
      },
    };
  },
}));

type Config = typeof import('../config');

/** One process launch: a fresh config.ts and secureStorage.ts over the same device storage. */
function launch(): Config {
  let config!: Config;
  jest.isolateModules(() => {
    config = require('../config');
  });
  return config;
}

/** A persisted session whose count key the Keystore can no longer decrypt, in two chunks. */
function storeUnreadableBlob(): void {
  mockSecure.set(`${SESSION_KEY}.chunks`, JSON.stringify({ n: 2, len: 10 }));
  mockSecure.set(`${SESSION_KEY}.chunk.0`, 'abcde');
  mockSecure.set(`${SESSION_KEY}.chunk.1`, 'fghij');
  mockPoisoned.add(`${SESSION_KEY}.chunks`);
  mockAsync.set(MARKER_KEY, '1');
}

/**
 * A persisted session in `chunks` pieces whose count key the Keystore cannot decrypt.
 * `recordChunkCount` writes the non-secret record an install made after GOO-535 would have.
 */
function storeUnreadableBlobOfChunks(chunks: number, recordChunkCount: boolean): void {
  mockSecure.set(`${SESSION_KEY}.chunks`, JSON.stringify({ n: chunks, len: chunks * 5 }));
  for (let index = 0; index < chunks; index += 1) {
    mockSecure.set(`${SESSION_KEY}.chunk.${index}`, 'abcde');
  }
  mockPoisoned.add(`${SESSION_KEY}.chunks`);
  mockAsync.set(MARKER_KEY, '1');
  if (recordChunkCount) mockAsync.set(CHUNK_COUNT_KEY, String(chunks));
}

/** A readable persisted session for `uid`, as the adapter writes it. */
function storeReadableSession(uid: string): void {
  const value = JSON.stringify({ user: { id: uid } });
  mockSecure.set(`${SESSION_KEY}.chunks`, JSON.stringify({ n: 1, len: value.length }));
  mockSecure.set(`${SESSION_KEY}.chunk.0`, value);
  mockAsync.set(MARKER_KEY, '1');
}

/** The session storage adapter alone, for the paths auth-js drives rather than config.ts. */
function launchStorage(): typeof import('../secureStorage') {
  let storage!: typeof import('../secureStorage');
  jest.isolateModules(() => {
    storage = require('../secureStorage');
  });
  return storage;
}

/** The session-presence helpers alone, over the same mock device storage. */
function launchPresence(): typeof import('../sessionPresence') {
  let presence!: typeof import('../sessionPresence');
  jest.isolateModules(() => {
    presence = require('../sessionPresence');
  });
  return presence;
}

async function bootstrapError(config: Config): Promise<unknown> {
  return config.ensureSupabaseAuth().then(
    () => {
      throw new Error('expected the bootstrap to refuse');
    },
    (e: unknown) => e,
  );
}

const count = () => mockAsync.get(COUNT_KEY) ?? null;
const deletedChunks = () =>
  mockOrder
    .filter((op) => op.startsWith(`secure delete ${SESSION_KEY}.chunk.`))
    .map((op) => Number(op.slice(`secure delete ${SESSION_KEY}.chunk.`.length)))
    .sort((a, b) => a - b);
const sessionKeysLeft = () => [...mockSecure.keys()].filter((k) => k.startsWith(SESSION_KEY));

const ORIGINAL_ENV = { ...process.env };

beforeEach(() => {
  mockSecure.clear();
  mockPoisoned.clear();
  mockUndeletable.clear();
  mockUnwritable.clear();
  mockAsync.clear();
  mockAsyncReadFailures.clear();
  mockAsyncWriteFailures.clear();
  mockAsyncRemoveFailures.clear();
  mockSecureReadFailures.clear();
  mockOrder.length = 0;
  mockCaptureMessage.mockReset();
  mockPoisonMessage.value = 'DecryptException: cipher rejected the stored value';
  let n = 0;
  mockSignInAnonymously.mockReset().mockImplementation(() => `anon-${++n}`);
  process.env = {
    ...ORIGINAL_ENV,
    EXPO_PUBLIC_SUPABASE_URL: `https://${URL_REF}.supabase.co`,
    EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
  };
});

afterAll(() => {
  process.env = ORIGINAL_ENV;
});

describe('an unreadable session blob', () => {
  it('refuses with SessionUnreadableError and mints nobody', async () => {
    storeUnreadableBlob();
    const config = launch();

    const error = await bootstrapError(config);

    expect(error).toBeInstanceOf(config.SessionUnreadableError);
    expect((error as Error).name).toBe('SessionUnreadableError');
    expect((error as Error).message).toBe(
      'Your session could not be read from secure storage. Please try again.',
    );
    expect((error as { offerFreshStart: boolean }).offerFreshStart).toBe(false);
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });

  it('counts one per launch, never per retry within a launch', async () => {
    storeUnreadableBlob();
    const first = launch();
    await bootstrapError(first);
    await bootstrapError(first);
    await bootstrapError(first);
    expect(count()).toBe('1');

    const second = launch();
    await bootstrapError(second);
    await bootstrapError(second);
    expect(count()).toBe('2');
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });

  it('offers the fresh start from the third launch, and on its retries', async () => {
    storeUnreadableBlob();
    for (let i = 0; i < 2; i += 1) {
      const error = await bootstrapError(launch());
      expect((error as { offerFreshStart: boolean }).offerFreshStart).toBe(false);
    }
    const third = launch();
    expect(((await bootstrapError(third)) as { offerFreshStart: boolean }).offerFreshStart).toBe(true);
    expect(((await bootstrapError(third)) as { offerFreshStart: boolean }).offerFreshStart).toBe(true);
    expect(count()).toBe('3');
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });

  it('still refuses after the Keystore retry policy is spent on a Keystore-signature failure', async () => {
    storeUnreadableBlob();
    mockPoisonMessage.value = 'Could not decrypt the value: keystore';
    const config = launch();

    const error = await bootstrapError(config);

    expect(error).toBeInstanceOf(config.SessionUnreadableError);
    expect(count()).toBe('1');
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });

  it('still refuses a locked iOS keychain, but never counts it as an unreadable launch', async () => {
    storeUnreadableBlob();
    mockPoisonMessage.value = 'User interaction is not allowed.';

    for (let i = 0; i < 3; i += 1) {
      const error = await bootstrapError(launch());
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).name).toBe('SessionUnreadableError');
      expect((error as { offerFreshStart: boolean }).offerFreshStart).toBe(false);
    }

    expect(count() ?? '0').toBe('0');
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });

  it('does not let a locked launch reach the offer from a count raised by real failures', async () => {
    storeUnreadableBlob();
    mockAsync.set(COUNT_KEY, '3');
    mockPoisonMessage.value = 'errSecInteractionNotAllowed';

    const error = await bootstrapError(launch());

    // A locked device is not the permanent failure the offer exists for, whatever the count says.
    expect((error as { offerFreshStart: boolean }).offerFreshStart).toBe(false);
    expect(count()).toBe('3');
  });
});

describe('startFreshSession', () => {
  it('removes every chunk, the legacy copy and the marker, resets the count, reports, and mints once', async () => {
    storeUnreadableBlob();
    mockAsync.set(SESSION_KEY, 'legacy plaintext copy');
    mockAsync.set(COUNT_KEY, '3');
    const config = launch();

    const uid = await config.startFreshSession();

    expect(uid).toBe('anon-1');
    expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
    // Every piece of the old blob went BEFORE the new session was written.
    const signIn = mockOrder.indexOf('signInAnonymously anon-1');
    for (const key of [`${SESSION_KEY}.chunks`, `${SESSION_KEY}.chunk.0`, `${SESSION_KEY}.chunk.1`]) {
      const deleted = mockOrder.indexOf(`secure delete ${key}`);
      expect(deleted).toBeGreaterThanOrEqual(0);
      expect(deleted).toBeLessThan(signIn);
    }
    expect(mockOrder.indexOf(`async remove ${SESSION_KEY}`)).toBeLessThan(signIn);
    expect(mockOrder.indexOf(`async remove ${MARKER_KEY}`)).toBeLessThan(signIn);
    // What is left is the new session alone.
    const { data } = await config.supabase.auth.getSession();
    expect(data.session?.user.id).toBe('anon-1');
    expect(sessionKeysLeft().sort()).toEqual([`${SESSION_KEY}.v2.chunk.0`, `${SESSION_KEY}.v2.chunks`]);
    expect(mockAsync.has(SESSION_KEY)).toBe(false);
    expect(count() ?? '0').toBe('0');
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
    expect(mockCaptureMessage).toHaveBeenCalledWith('session unreadable: user started fresh', {
      level: 'warning',
      tags: { flow: 'sessionUnreadable' },
      extra: { launches: 3 },
    });
  });

  it('never deletes a session that reads fine by the time the user taps', async () => {
    // Three iOS locked-keychain launches can raise the offer on a process whose session reads.
    storeReadableSession('perm-1');
    mockAsync.set(COUNT_KEY, '3');
    const config = launch();

    await expect(config.startFreshSession()).resolves.toBe('perm-1');

    expect(mockSignInAnonymously).not.toHaveBeenCalled();
    expect(mockOrder.filter((op) => op.startsWith('secure delete'))).toEqual([
      `secure delete ${SESSION_KEY}.chunk.0`,
      `secure delete ${SESSION_KEY}.chunks`,
    ]);
    expect(sessionKeysLeft().sort()).toEqual([`${SESSION_KEY}.v2.chunk.0`, `${SESSION_KEY}.v2.chunks`]);
    expect(mockAsync.get(MARKER_KEY)).toBe('1');
    expect(count() ?? '0').toBe('0');
    expect(mockCaptureMessage).not.toHaveBeenCalled();
  });

  it('keeps the offer, and the count, when the removal does not take', async () => {
    storeUnreadableBlob();
    mockUndeletable.add(`${SESSION_KEY}.chunks`);
    mockAsync.set(COUNT_KEY, '2');
    const config = launch();
    const shown = await bootstrapError(config);
    expect((shown as { offerFreshStart: boolean }).offerFreshStart).toBe(true);

    const error = await config.startFreshSession().then(
      () => {
        throw new Error('expected the fresh start to refuse');
      },
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(config.SessionUnreadableError);
    expect((error as { offerFreshStart: boolean }).offerFreshStart).toBe(true);
    expect(count()).toBe('3');
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });

  it('mints exactly one account for two concurrent taps', async () => {
    storeUnreadableBlob();
    const config = launch();

    const [a, b] = await Promise.all([config.startFreshSession(), config.startFreshSession()]);

    expect(a).toBe('anon-1');
    expect(b).toBe('anon-1');
    expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
  });

  it('waits out a bootstrap already in flight, then starts fresh', async () => {
    storeUnreadableBlob();
    const config = launch();

    const bootstrap = config.ensureSupabaseAuth();
    const fresh = config.startFreshSession();

    await expect(bootstrap).rejects.toBeInstanceOf(config.SessionUnreadableError);
    await expect(fresh).resolves.toBe('anon-1');
    expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
  });

  it('mints once for two taps landing during a bootstrap, and joins a later bootstrap to it', async () => {
    storeUnreadableBlob();
    const config = launch();

    const bootstrap = config.ensureSupabaseAuth();
    const taps = [config.startFreshSession(), config.startFreshSession()];
    await bootstrap.catch(() => undefined);
    const later = config.ensureSupabaseAuth();

    await expect(Promise.all([...taps, later])).resolves.toEqual(['anon-1', 'anon-1', 'anon-1']);
    expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
    expect(mockCaptureMessage).toHaveBeenCalledTimes(1);
  });

  it('re-reads after the bootstrap it waited for, so a session that bootstrap found is kept', async () => {
    storeReadableSession('perm-1');
    const config = launch();

    const bootstrap = config.ensureSupabaseAuth();
    const fresh = config.startFreshSession();

    await expect(bootstrap).resolves.toBe('perm-1');
    await expect(fresh).resolves.toBe('perm-1');
    expect(mockOrder.filter((op) => op.startsWith('secure delete'))).toEqual([
      `secure delete ${SESSION_KEY}.chunk.0`,
      `secure delete ${SESSION_KEY}.chunks`,
    ]);
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });

  it('leaves the next launch reading the new session, not minting again', async () => {
    storeUnreadableBlob();
    await launch().startFreshSession();

    const uid = await launch().ensureSupabaseAuth();

    expect(uid).toBe('anon-1');
    expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
    expect(sessionKeysLeft().sort()).toEqual([`${SESSION_KEY}.v2.chunk.0`, `${SESSION_KEY}.v2.chunks`]);
  });
});

describe('the count resets whenever bootstrap returns a session', () => {
  it('on a successful read of the existing session', async () => {
    storeReadableSession('perm-1');
    mockAsync.set(COUNT_KEY, '2');

    await expect(launch().ensureSupabaseAuth()).resolves.toBe('perm-1');

    expect(count() ?? '0').toBe('0');
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });

  it('on a first-launch anonymous mint', async () => {
    mockAsync.set(COUNT_KEY, '2');

    await expect(launch().ensureSupabaseAuth()).resolves.toBe('anon-1');

    expect(count() ?? '0').toBe('0');
  });
});

describe('migrating legacy session keys to AFTER_FIRST_UNLOCK (GOO-588)', () => {
  it('keeps the same session, verifies v2, then deletes v1', async () => {
    storeReadableSession('perm-legacy');

    await expect(launch().ensureSupabaseAuth()).resolves.toBe('perm-legacy');

    const v2CountKey = `${SESSION_KEY}.v2.chunks`;
    const v2ChunkKey = `${SESSION_KEY}.v2.chunk.0`;
    expect(mockSecure.get(v2ChunkKey)).toBe(JSON.stringify({ user: { id: 'perm-legacy' } }));
    expect(mockSecure.has(v2CountKey)).toBe(true);
    const v2Write = mockOrder.findIndex((op) => op === `secure set ${v2CountKey}`);
    const v1Delete = mockOrder.findIndex((op) => op === `secure delete ${SESSION_KEY}.chunk.0`);
    const verificationReads = mockOrder
      .slice(v2Write + 1, v1Delete)
      .filter((op) => op === `secure get ${v2CountKey}` || op === `secure get ${v2ChunkKey}`);
    expect(verificationReads).toEqual([`secure get ${v2CountKey}`, `secure get ${v2ChunkKey}`]);
    expect(v1Delete).toBeGreaterThan(v2Write);
    expect(mockSecure.has(`${SESSION_KEY}.chunks`)).toBe(false);
    expect(mockSecure.has(`${SESSION_KEY}.chunk.0`)).toBe(false);
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });

  it('keeps the v1 session when the v2 write fails', async () => {
    storeReadableSession('perm-legacy');
    mockUnwritable.add(`${SESSION_KEY}.v2.chunk.0`);

    await expect(launch().ensureSupabaseAuth()).resolves.toBe('perm-legacy');

    expect(mockSecure.has(`${SESSION_KEY}.chunks`)).toBe(true);
    expect(mockSecure.has(`${SESSION_KEY}.chunk.0`)).toBe(true);
    expect(mockSecure.has(`${SESSION_KEY}.v2.chunks`)).toBe(false);
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });

  it('uses a readable v1 session when a later cold launch cannot read v2', async () => {
    storeReadableSession('perm-legacy');
    mockPoisoned.add(`${SESSION_KEY}.v2.chunks`);

    await expect(launch().ensureSupabaseAuth()).resolves.toBe('perm-legacy');

    expect(mockSecure.has(`${SESSION_KEY}.chunk.0`)).toBe(true);
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
  });
});

describe("the 'clear-marker-then-mint' path is unchanged", () => {
  it('clears a stale marker before minting, exactly once', async () => {
    mockAsync.set(MARKER_KEY, '1');

    await expect(launch().ensureSupabaseAuth()).resolves.toBe('anon-1');

    expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
    expect(mockOrder.indexOf(`async remove ${MARKER_KEY}`)).toBeLessThan(
      mockOrder.indexOf('signInAnonymously anon-1'),
    );
    // The fresh session re-marks itself present once written.
    expect(mockAsync.get(MARKER_KEY)).toBe('1');
    expect(mockCaptureMessage).not.toHaveBeenCalled();
  });
});

describe('removing a blob whose count key cannot be read (GOO-535)', () => {
  it('removes all three chunks from the non-secret record, and mints exactly one session', async () => {
    storeUnreadableBlobOfChunks(3, true);
    const config = launch();

    const uid = await config.startFreshSession();

    expect(uid).toBe('anon-1');
    expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
    // The record said three, so three went — and nothing beyond them was even attempted.
    expect(deletedChunks()).toEqual([0, 1, 2]);
    const signIn = mockOrder.indexOf('signInAnonymously anon-1');
    for (let index = 0; index < 3; index += 1) {
      expect(mockOrder.indexOf(`secure delete ${SESSION_KEY}.chunk.${index}`)).toBeLessThan(signIn);
    }
    expect(sessionKeysLeft().sort()).toEqual([`${SESSION_KEY}.v2.chunk.0`, `${SESSION_KEY}.v2.chunks`]);
    // The record now describes the new one-chunk session, not the discarded three.
    expect(mockAsync.get(CHUNK_COUNT_KEY)).toBe('1');
  });

  it('records the chunk count on every successful write, keyed beside the marker', async () => {
    const storage = launchStorage();

    await storage.secureSessionStorage.setItem(SESSION_KEY, 'a'.repeat(4000));

    // 4000 bytes at 1600 per chunk is three pieces.
    expect(mockAsync.get(CHUNK_COUNT_KEY)).toBe('3');
    expect(mockAsync.get(MARKER_KEY)).toBe('1');
  });

  it('falls back to the bounded sweep for an install that wrote before the record existed', async () => {
    storeUnreadableBlobOfChunks(3, false);
    const config = launch();

    await expect(config.startFreshSession()).resolves.toBe('anon-1');

    // No record, no readable count: the bounded sweep is all that is left, and it must
    // reach every index the bound promises — not stop at the three that happen to exist.
    expect(deletedChunks()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(sessionKeysLeft().sort()).toEqual([`${SESSION_KEY}.v2.chunk.0`, `${SESSION_KEY}.v2.chunks`]);
  });

  it('treats corrupt metadata exactly like a count it cannot decrypt', async () => {
    // Not poisoned — it READS, and decodes to nothing. The old code built an empty
    // known-chunk list from it and deleted only the `.chunks` key (Copilot, ~362).
    storeUnreadableBlobOfChunks(3, true);
    mockPoisoned.delete(`${SESSION_KEY}.chunks`);
    mockSecure.set(`${SESSION_KEY}.chunks`, 'not json');
    const config = launch();

    await expect(config.startFreshSession()).resolves.toBe('anon-1');

    expect(deletedChunks()).toEqual([0, 1, 2]);
    expect(sessionKeysLeft().sort()).toEqual([`${SESSION_KEY}.v2.chunk.0`, `${SESSION_KEY}.v2.chunks`]);
  });

  it('still removes the chunks on an ordinary sign-out with an unreadable count', async () => {
    storeUnreadableBlobOfChunks(2, true);
    mockAsync.set(SESSION_KEY, 'legacy plaintext copy');

    await launchStorage().secureSessionStorage.removeItem(SESSION_KEY);

    expect(deletedChunks()).toEqual([0, 1]);
    expect(sessionKeysLeft()).toEqual([]);
    expect(mockAsync.has(SESSION_KEY)).toBe(false);
    expect(mockAsync.has(MARKER_KEY)).toBe(false);
    expect(mockAsync.has(CHUNK_COUNT_KEY)).toBe(false);
  });
});

describe('a chunk delete that fails (GOO-535)', () => {
  it('leaves the count key and the marker, refuses, and mints nobody', async () => {
    storeUnreadableBlobOfChunks(3, true);
    mockUndeletable.add(`${SESSION_KEY}.chunk.1`);
    mockAsync.set(COUNT_KEY, '3');
    const config = launch();

    const error = await config.startFreshSession().then(
      () => {
        throw new Error('expected the fresh start to refuse');
      },
      (e: unknown) => e,
    );

    expect(error).toBeInstanceOf(config.SessionUnreadableError);
    expect((error as { offerFreshStart: boolean }).offerFreshStart).toBe(true);
    expect(mockSignInAnonymously).not.toHaveBeenCalled();
    // The count key stays, so the probe still answers 'present' and the GOO-490 gate
    // keeps refusing rather than minting a second account over the fragments.
    expect(mockSecure.has(`${SESSION_KEY}.chunks`)).toBe(true);
    expect(mockSecure.has(`${SESSION_KEY}.chunk.1`)).toBe(true);
    expect(mockAsync.get(MARKER_KEY)).toBe('1');
    // Stopping at the failure is the point: nothing past it was attempted.
    expect(deletedChunks()).toEqual([0]);
    expect(mockCaptureMessage).toHaveBeenCalledWith(
      'secure session blob only partly removed',
      expect.objectContaining({ level: 'warning' }),
    );
  });

  it('clears the marker only once the whole blob is gone', async () => {
    storeUnreadableBlobOfChunks(2, true);
    mockUndeletable.add(`${SESSION_KEY}.chunk.0`);

    await launchStorage().secureSessionStorage.removeItem(SESSION_KEY);

    // A marker cleared over a half-present blob is the mint-a-second-user path (GOO-490).
    expect(mockAsync.get(MARKER_KEY)).toBe('1');
    expect(mockAsync.get(CHUNK_COUNT_KEY)).toBe('2');
  });
});

describe('the session presence boundary', () => {
  it('keeps marker operations advisory when AsyncStorage fails', async () => {
    const presence = launchPresence();
    mockAsyncReadFailures.add(MARKER_KEY);
    await expect(presence.hasPersistedSessionMarker(SESSION_KEY)).resolves.toBe(false);

    mockAsyncWriteFailures.add(MARKER_KEY);
    await expect(presence.markSessionPresent(SESSION_KEY, true)).resolves.toBeUndefined();
    mockAsyncRemoveFailures.add(MARKER_KEY);
    await expect(presence.clearSessionMarker(SESSION_KEY)).resolves.toBeUndefined();
  });

  it('probes unsafe keys only in legacy storage and reports read failures as unreadable', async () => {
    const presence = launchPresence();
    mockAsync.set('unsafe/key', 'legacy');
    await expect(presence.probePersistedSessionBlob('unsafe/key')).resolves.toBe('present');
    mockAsync.delete('unsafe/key');
    await expect(presence.probePersistedSessionBlobDetail('unsafe/key')).resolves.toEqual({
      probe: 'absent',
      failure: null,
    });
    mockAsyncReadFailures.add('unsafe/key');
    await expect(presence.probePersistedSessionBlobDetail('unsafe/key')).resolves.toEqual({
      probe: 'unreadable',
      failure: null,
    });
  });

  it('finds either secure namespace and falls back only when the native module is missing', async () => {
    const presence = launchPresence();
    mockSecure.set(`${SESSION_KEY}.v2.chunks`, JSON.stringify({ n: 1, len: 4 }));
    await expect(presence.probePersistedSessionBlob(SESSION_KEY)).resolves.toBe('present');

    mockSecure.clear();
    mockSecure.set(`${SESSION_KEY}.chunks`, JSON.stringify({ n: 1, len: 4 }));
    await expect(presence.probePersistedSessionBlob(SESSION_KEY)).resolves.toBe('present');

    mockSecure.clear();
    mockSecureReadFailures.set(
      `${SESSION_KEY}.v2.chunks`,
      new Error('TurboModuleRegistry: ExpoSecureStore could not be found'),
    );
    mockAsync.set(SESSION_KEY, 'legacy');
    await expect(presence.probePersistedSessionBlob(SESSION_KEY)).resolves.toBe('present');

    mockAsyncReadFailures.add(SESSION_KEY);
    await expect(presence.probePersistedSessionBlob(SESSION_KEY)).resolves.toBe('unreadable');
  });

  it('fails closed on other secure-store failures and exposes their reason', async () => {
    const presence = launchPresence();
    mockSecureReadFailures.set(`${SESSION_KEY}.v2.chunks`, new Error('SecureStore unavailable'));
    await expect(presence.probePersistedSessionBlobDetail(SESSION_KEY)).resolves.toEqual({
      probe: 'unreadable',
      failure: 'unavailable',
    });
  });
});
