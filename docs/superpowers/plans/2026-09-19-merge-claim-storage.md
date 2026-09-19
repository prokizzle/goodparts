# Per-Token, Durable Merge-Claim Storage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the single-slot, never-throwing merge-claim storage with a bounded list of
claims kept in one SecureStore record whose writes are confirmed durable within a deadline,
so a newer sign-in can no longer overwrite a claim still owed to another account (GOO-579)
and no claim decision rests on a write that only reached a memory cache (GOO-582).

**Architecture:** Three new covered modules carry the logic:
- `claimSecureStore.ts`: SecureStore calls with a deadline and a direct read-back.
- `pendingMergeClaims.ts`: the pure list rules.
- `pendingClaimStore.ts`: loading and saving the list, including the one-time migration from
  the four legacy keys.

`auth.ts`, which sits outside the coverage gate, keeps only the wiring. Its redeem path loops
over the claims (Task 5), and its mint path adds a claim to the list (Task 6).

**Tech Stack:** Expo SDK 57, `expo-secure-store` (already installed), TypeScript, Jest 29.7
(`jest-expo`).

**Spec:** `apps/goodparts/docs/superpowers/specs/2026-09-18-merge-claim-storage-design.md`

## Global Constraints

- Every path is relative to `apps/goodparts/`. Run every command from there.
- `PENDING_MERGE_CLAIMS_KEY = 'goodparts.pendingMergeClaims.v1'`; `MAX_PENDING_CLAIMS = 4`.
- A full store (4 live claims) and a write that is not durable both refuse the sign-in with
  the existing `AnonymousDataWouldBeLostError`.
- Durable means SecureStore only: a direct read-back that returns the value written, within
  the deadline. The memory cache and AsyncStorage never count. The claim record is never
  written through `secureSessionStorage`.
- Keychain accessibility for the claim record is built as
  `SecureStore[SESSION_KEYCHAIN_ACCESSIBILITY]`, never a literal.
- The claim record is written unchunked. A serialized list larger than `MAX_CHUNK_BYTES`
  (1600, from `secureSessionChunks.ts`) is refused as not durable.
- The four legacy keys are read and removed only through `secureSessionStorage`, because it
  wrote them in chunked form; they are removed only after the migrated list is durable.
- No list is mutated in place; every list operation returns a new array.
- Coverage threshold is 100% on `src/**/*.ts`. The new modules are fully covered. `auth.ts`
  is coverage-excluded, so its behaviour is pinned by the harness in
  `src/supabase/__tests__/authMergedTakes.test.ts` and a static-source contract test.
- No new dependency and no `package.json` change. The Expo fingerprint must not move.
- No server change; the one-hour TTL (`merge_claim_ttl()`) stays the authority.
- Commits use jj: `jj commit -m "<message>"`. The work sits on bookmark
  `nick/goo-582-claim-storage`.

## Spec refinements made while planning (binding)

1. **The keychain options are not exported from `secureStorage.ts`.** That file is
   coverage-excluded and pulls in the session adapter. `claimSecureStore.ts` builds its own
   `CLAIM_STORE_OPTIONS` from the shared `SESSION_KEYCHAIN_ACCESSIBILITY`, and
   `secureStoreOptionsContract.test.ts` is extended to pin that file too (Task 1).
2. **The migration lives in a covered module** (`pendingClaimStore.ts`), not in `auth.ts`
   (Task 4).
3. **`redeemableClaims` is not a pure function.** The destination rule
   `pendingClaimVerdict` is async (it may read the live session), so `pendingMergeClaims.ts`
   exports `oldestFirst`, and `auth.ts` applies the verdict to each claim (Task 5).
4. **Combining outcomes.** One redeem pass can settle several claims, while callers take one
   `PendingClaimOutcome`. `combineClaimOutcomes` returns the highest-ranked outcome:
   `kept > spent > merged > held > none`, first wins on a tie. `kept` ranks first so that a
   claim still owed a retry keeps the follow-up chain running. An empty pass is `none`
   (Task 3).
5. **An unreadable store holds.** A read that fails returns
   `{ kind: 'held', reason: 'destination-unknown' }` without attempting anything (Task 5).
6. **A mint write that may have landed is cleaned up.** When the list write after a mint is
   not durable, the new token is removed best-effort, as today's `tokenReplaced` path does
   (Task 6).
7. **A write that never settles** is covered at the unit level (Task 1, fake timers). The
   `auth.ts` harness covers a write that throws or is dropped (Task 6).

---

### Task 1: `claimSecureStore.ts`, SecureStore with a deadline and a read-back

**Files:**
- Create: `src/services/claimSecureStore.ts`
- Test: `src/services/__tests__/claimSecureStore.test.ts`
- Modify: `src/__tests__/secureStoreOptionsContract.test.ts` (add one `describe` block)

**Interfaces:**
- Consumes: `SESSION_KEYCHAIN_ACCESSIBILITY` from `src/services/secureStoreAccess.ts`.
- Produces:
  - `type DurableWrite = 'durable' | 'not-durable'`
  - `type ClaimRead = { readonly ok: true; readonly value: string | null } | { readonly ok: false }`
  - `type ClaimStorageOp = 'write' | 'read' | 'remove'`
  - `type ClaimStorageFailure = 'threw' | 'timeout' | 'mismatch'`
  - `interface NativeSecureStore { setItemAsync; getItemAsync; deleteItemAsync }`
  - `interface ClaimSecureStore { write(key, value): Promise<DurableWrite>; read(key): Promise<ClaimRead>; remove(key): Promise<DurableWrite> }`
  - `const CLAIM_STORAGE_DEADLINE_MS = 4_000`
  - `const CLAIM_STORE_OPTIONS: SecureStore.SecureStoreOptions`
  - `function createClaimSecureStore(native?, deadlineMs?, onFailure?): ClaimSecureStore`

- [ ] **Step 1: Write the failing tests**

`src/services/__tests__/claimSecureStore.test.ts`:

```ts
import {
  CLAIM_STORAGE_DEADLINE_MS,
  CLAIM_STORE_OPTIONS,
  createClaimSecureStore,
  type NativeSecureStore,
} from '../claimSecureStore';

// The native module is never called here: every test injects `native`. The mock only lets the
// module's import and its CLAIM_STORE_OPTIONS evaluate outside a device.
jest.mock('expo-secure-store', () => ({ AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK' }));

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
});
```

Add to `src/__tests__/secureStoreOptionsContract.test.ts`, inside the file's top level. Match
the file's existing `readFileSync` and path style: read the file once, then add these tests.

```ts
describe('the merge-claim store', () => {
  const CLAIM_STORE = path.join(__dirname, '..', 'services', 'claimSecureStore.ts');
  const claimSource = readFileSync(CLAIM_STORE, 'utf8');

  it('builds keychainAccessible from the shared constant, not a literal', () => {
    const assignments = claimSource.match(/keychainAccessible:[^,}\n]+/g) ?? [];
    expect(assignments).toEqual(['keychainAccessible: SecureStore[SESSION_KEYCHAIN_ACCESSIBILITY]']);
  });
});
```

If the file does not already import `path`, use the same way it builds its `ADAPTER` path.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest src/services/__tests__/claimSecureStore.test.ts src/__tests__/secureStoreOptionsContract.test.ts`
Expected: FAIL: `Cannot find module '../claimSecureStore'` and `ENOENT` for `claimSecureStore.ts`.

- [ ] **Step 3: Write the implementation**

`src/services/claimSecureStore.ts`:

```ts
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
 * from waiting on it.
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

const TIMED_OUT = Symbol('timed-out');

async function withDeadline<T>(ms: number, work: () => Promise<T>): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<typeof TIMED_OUT>((resolve) => {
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
      return got === TIMED_OUT ? { ok: false, failure: 'timeout' } : { ok: true, value: got };
    } catch {
      return { ok: false, failure: 'threw' };
    }
  }

  async function run(work: () => Promise<void>): Promise<ClaimStorageFailure | null> {
    try {
      return (await withDeadline(deadlineMs, work)) === TIMED_OUT ? 'timeout' : null;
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
```

- [ ] **Step 4: Run the tests to verify they pass, with full coverage**

Run: `npx jest src/services/__tests__/claimSecureStore.test.ts src/__tests__/secureStoreOptionsContract.test.ts --coverage --collectCoverageFrom=src/services/claimSecureStore.ts`
Expected: PASS; 100% statements, branches, functions and lines for `claimSecureStore.ts`.
Then `npm run typecheck`: clean.

- [ ] **Step 5: Commit**

```bash
jj commit -m "feat(goodparts): SecureStore claim storage with deadlines and read-back (GOO-582)"
```

---

### Task 2: `pendingMergeClaims.ts`, the pure list rules

**Files:**
- Create: `src/services/pendingMergeClaims.ts`
- Test: `src/services/__tests__/pendingMergeClaims.test.ts`

**Interfaces:**
- Consumes: `UNBOUND_CLAIM_DESTINATION` from `src/services/anonymousDataGuard.ts`;
  `claimOriginSource`, `MERGE_CLAIM_ORIGIN_KEY` from `src/services/mergedTakeOwners.ts`.
- Produces:
  - `interface PendingMergeClaim { readonly token: string; readonly sourceUid: string | null; readonly destination: string; readonly mintedAt: number }`
  - `const PENDING_MERGE_CLAIMS_KEY = 'goodparts.pendingMergeClaims.v1'`
  - `const MAX_PENDING_CLAIMS = 4`
  - `const CLAIM_CLIENT_TTL_MS = 65 * 60_000`
  - `const LEGACY_CLAIM_KEYS: { token; destination; source; origin }` (exact strings below)
  - `interface LegacyClaimValues { token: string | null; destination: string | null; source: string | null; origin: string | null }`
  - `parsePendingClaims(raw: string | null): readonly PendingMergeClaim[]`
  - `serializePendingClaims(list: readonly PendingMergeClaim[]): string`
  - `addPendingClaim(list, claim, now: number): { full: true } | { full: false; list: readonly PendingMergeClaim[] }`
  - `bindPendingClaim(list, token: string, uid: string): readonly PendingMergeClaim[]`
  - `removePendingClaim(list, token: string): readonly PendingMergeClaim[]`
  - `oldestFirst(list): readonly PendingMergeClaim[]`
  - `claimFromLegacyKeys(values: LegacyClaimValues, now: number): PendingMergeClaim | null`

- [ ] **Step 1: Write the failing tests**

`src/services/__tests__/pendingMergeClaims.test.ts`:

```ts
import { UNBOUND_CLAIM_DESTINATION } from '../anonymousDataGuard';
import { encodeClaimOrigin } from '../mergedTakeOwners';
import {
  CLAIM_CLIENT_TTL_MS,
  LEGACY_CLAIM_KEYS,
  MAX_PENDING_CLAIMS,
  PENDING_MERGE_CLAIMS_KEY,
  addPendingClaim,
  bindPendingClaim,
  claimFromLegacyKeys,
  oldestFirst,
  parsePendingClaims,
  removePendingClaim,
  serializePendingClaims,
  type PendingMergeClaim,
} from '../pendingMergeClaims';

const NOW = 10_000_000;

function claim(token: string, over: Partial<PendingMergeClaim> = {}): PendingMergeClaim {
  return { token, sourceUid: `src-${token}`, destination: UNBOUND_CLAIM_DESTINATION, mintedAt: NOW, ...over };
}

describe('keys', () => {
  it('names the record and the four legacy keys exactly', () => {
    expect(PENDING_MERGE_CLAIMS_KEY).toBe('goodparts.pendingMergeClaims.v1');
    expect(LEGACY_CLAIM_KEYS).toEqual({
      token: 'goodparts.pendingMergeClaim',
      destination: 'goodparts.pendingMergeClaimDestination',
      source: 'goodparts.pendingMergeClaimSource',
      origin: 'goodparts.pendingMergeClaimOrigin.v1',
    });
  });
});

describe('parse and serialize', () => {
  it('round-trips a list', () => {
    const list = [claim('a'), claim('b', { destination: 'perm-b', sourceUid: null })];
    expect(parsePendingClaims(serializePendingClaims(list))).toEqual(list);
  });

  it.each([
    ['null', null],
    ['malformed JSON', '{'],
    ['a wrong version', JSON.stringify({ v: 2, claims: [claim('a')] })],
    ['claims that are not a list', JSON.stringify({ v: 1, claims: 'x' })],
    ['a bare array', JSON.stringify([claim('a')])],
  ])('reads %s as no claims', (_label, raw) => {
    expect(parsePendingClaims(raw)).toEqual([]);
  });

  it.each([
    ['an empty token', { token: '' }],
    ['a numeric token', { token: 7 }],
    ['an empty destination', { destination: '' }],
    ['an empty source', { sourceUid: '' }],
    ['a numeric source', { sourceUid: 3 }],
    ['a non-finite mint time', { mintedAt: 'yesterday' }],
    ['a null entry', null],
  ])('drops only an entry with %s', (_label, bad) => {
    const good = claim('good');
    const entry = bad === null ? null : { ...claim('bad'), ...bad };
    const raw = JSON.stringify({ v: 1, claims: [entry, good] });
    expect(parsePendingClaims(raw)).toEqual([good]);
  });

  it('keeps the first of two entries with the same token', () => {
    const first = claim('a', { destination: 'perm-b' });
    const raw = JSON.stringify({ v: 1, claims: [first, claim('a')] });
    expect(parsePendingClaims(raw)).toEqual([first]);
  });
});

describe('addPendingClaim', () => {
  it('appends to a list with room, returning a new array', () => {
    const list = [claim('a')];
    const result = addPendingClaim(list, claim('b'), NOW);
    expect(result).toEqual({ full: false, list: [claim('a'), claim('b')] });
    expect(list).toEqual([claim('a')]);
  });

  it('prunes claims past the client TTL before counting', () => {
    const stale = claim('old', { mintedAt: NOW - CLAIM_CLIENT_TTL_MS - 1 });
    const edge = claim('edge', { mintedAt: NOW - CLAIM_CLIENT_TTL_MS });
    const live = [claim('a'), claim('b'), claim('c')];
    expect(addPendingClaim([stale, ...live], claim('d'), NOW)).toEqual({
      full: false,
      list: [...live, claim('d')],
    });
    expect(addPendingClaim([edge], claim('d'), NOW)).toEqual({ full: false, list: [edge, claim('d')] });
  });

  it(`refuses a claim when ${MAX_PENDING_CLAIMS} live claims remain`, () => {
    const live = ['a', 'b', 'c', 'd'].map((t) => claim(t));
    expect(addPendingClaim(live, claim('e'), NOW)).toEqual({ full: true });
  });

  it('replaces an entry with the same token rather than adding a second', () => {
    const result = addPendingClaim([claim('a', { destination: 'perm-b' })], claim('a'), NOW);
    expect(result).toEqual({ full: false, list: [claim('a')] });
  });
});

describe('bind and remove', () => {
  it('binds only the named token', () => {
    const list = [claim('a'), claim('b')];
    expect(bindPendingClaim(list, 'b', 'perm-b')).toEqual([claim('a'), claim('b', { destination: 'perm-b' })]);
    expect(list[1].destination).toBe(UNBOUND_CLAIM_DESTINATION);
  });

  it('leaves the list unchanged when binding an absent token', () => {
    expect(bindPendingClaim([claim('a')], 'zz', 'perm-b')).toEqual([claim('a')]);
  });

  it('removes only the named token', () => {
    const list = [claim('a'), claim('b')];
    expect(removePendingClaim(list, 'a')).toEqual([claim('b')]);
    expect(list).toHaveLength(2);
  });
});

describe('oldestFirst', () => {
  it('orders by mint time, keeping list order on a tie, without mutating', () => {
    const list = [claim('late', { mintedAt: NOW + 5 }), claim('a'), claim('b')];
    expect(oldestFirst(list).map((c) => c.token)).toEqual(['a', 'b', 'late']);
    expect(list[0].token).toBe('late');
  });
});

describe('claimFromLegacyKeys', () => {
  const base = { token: 'tok', destination: 'perm-b', source: 'anon-src', origin: encodeClaimOrigin('tok', 'anon-a') };

  it('takes the source from the origin record when it names this token', () => {
    expect(claimFromLegacyKeys(base, NOW)).toEqual({
      token: 'tok',
      sourceUid: 'anon-a',
      destination: 'perm-b',
      mintedAt: NOW,
    });
  });

  it('falls back to the advisory source when the origin names another token', () => {
    const values = { ...base, origin: encodeClaimOrigin('other', 'anon-x') };
    expect(claimFromLegacyKeys(values, NOW)?.sourceUid).toBe('anon-src');
  });

  it('keeps the claim with no source when neither proves one', () => {
    expect(claimFromLegacyKeys({ ...base, origin: null, source: null }, NOW)?.sourceUid).toBeNull();
  });

  it('treats a missing destination as unbound', () => {
    expect(claimFromLegacyKeys({ ...base, destination: null }, NOW)?.destination).toBe(UNBOUND_CLAIM_DESTINATION);
  });

  it('returns null without a token', () => {
    expect(claimFromLegacyKeys({ ...base, token: null }, NOW)).toBeNull();
    expect(claimFromLegacyKeys({ ...base, token: '' }, NOW)).toBeNull();
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest src/services/__tests__/pendingMergeClaims.test.ts`
Expected: FAIL: `Cannot find module '../pendingMergeClaims'`.

- [ ] **Step 3: Write the implementation**

`src/services/pendingMergeClaims.ts`:

```ts
/**
 * The pending merge claims this device holds, as one list (GOO-579).
 *
 * The app used to keep one claim in four keys, so a newer mint overwrote a claim still owed to
 * another account. The list keeps every claim until it redeems, is spent, or passes the client's
 * TTL estimate, and refuses a fifth live one rather than drop it. Each entry carries its own token,
 * source, destination and mint time, so they can never be paired inconsistently (GOO-582).
 *
 * Pure: nothing here does I/O or mutates its input. pendingClaimStore.ts loads and saves the list.
 */
import { UNBOUND_CLAIM_DESTINATION } from './anonymousDataGuard';
import { claimOriginSource, MERGE_CLAIM_ORIGIN_KEY } from './mergedTakeOwners';

export interface PendingMergeClaim {
  readonly token: string;
  /** The anonymous account the claim moves. Null only for a migrated claim with no provable source. */
  readonly sourceUid: string | null;
  /** The account the claim may be redeemed into, or UNBOUND_CLAIM_DESTINATION before the switch. */
  readonly destination: string;
  /** When minting started, client clock, epoch ms. */
  readonly mintedAt: number;
}

export const PENDING_MERGE_CLAIMS_KEY = 'goodparts.pendingMergeClaims.v1';
export const MAX_PENDING_CLAIMS = 4;
/**
 * How long the client keeps a claim before treating it as expired: the server's one-hour
 * merge_claim_ttl() plus the margin mergeClaimRetry's follow-ups already allow (about 64 minutes).
 * An estimate for pruning only; the server decides.
 */
export const CLAIM_CLIENT_TTL_MS = 65 * 60_000;

/** The single-claim keys this list replaces, read once by the migration in pendingClaimStore.ts. */
export const LEGACY_CLAIM_KEYS = {
  token: 'goodparts.pendingMergeClaim',
  destination: 'goodparts.pendingMergeClaimDestination',
  source: 'goodparts.pendingMergeClaimSource',
  origin: MERGE_CLAIM_ORIGIN_KEY,
} as const;

export interface LegacyClaimValues {
  readonly token: string | null;
  readonly destination: string | null;
  readonly source: string | null;
  readonly origin: string | null;
}

const VERSION = 1;

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

function toClaim(value: unknown): PendingMergeClaim | null {
  if (typeof value !== 'object' || value === null) return null;
  const { token, sourceUid, destination, mintedAt } = value as Record<string, unknown>;
  if (!isText(token) || !isText(destination)) return null;
  if (sourceUid !== null && !isText(sourceUid)) return null;
  if (typeof mintedAt !== 'number' || !Number.isFinite(mintedAt)) return null;
  return { token, sourceUid, destination, mintedAt };
}

export function parsePendingClaims(raw: string | null): readonly PendingMergeClaim[] {
  if (raw === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return [];
  const { v, claims } = parsed as { v?: unknown; claims?: unknown };
  if (v !== VERSION || !Array.isArray(claims)) return [];
  return claims.reduce<readonly PendingMergeClaim[]>((kept, entry) => {
    const next = toClaim(entry);
    if (!next || kept.some((c) => c.token === next.token)) return kept;
    return [...kept, next];
  }, []);
}

export function serializePendingClaims(list: readonly PendingMergeClaim[]): string {
  return JSON.stringify({ v: VERSION, claims: list });
}

export function addPendingClaim(
  list: readonly PendingMergeClaim[],
  claim: PendingMergeClaim,
  now: number,
): { full: true } | { full: false; list: readonly PendingMergeClaim[] } {
  const live = list.filter((c) => c.token !== claim.token && now - c.mintedAt <= CLAIM_CLIENT_TTL_MS);
  if (live.length >= MAX_PENDING_CLAIMS) return { full: true };
  return { full: false, list: [...live, claim] };
}

export function bindPendingClaim(
  list: readonly PendingMergeClaim[],
  token: string,
  uid: string,
): readonly PendingMergeClaim[] {
  return list.map((c) => (c.token === token ? { ...c, destination: uid } : c));
}

export function removePendingClaim(
  list: readonly PendingMergeClaim[],
  token: string,
): readonly PendingMergeClaim[] {
  return list.filter((c) => c.token !== token);
}

/** Oldest mint first; Array.prototype.sort is stable, so ties keep list order. */
export function oldestFirst(list: readonly PendingMergeClaim[]): readonly PendingMergeClaim[] {
  return [...list].sort((a, b) => a.mintedAt - b.mintedAt);
}

/**
 * The claim the four legacy keys describe. `now` stands in for the unknown mint time, which can
 * only make the client keep it longer than the server will; the server's TTL still decides.
 */
export function claimFromLegacyKeys(values: LegacyClaimValues, now: number): PendingMergeClaim | null {
  if (!isText(values.token)) return null;
  const proven = claimOriginSource(values.origin, values.token);
  return {
    token: values.token,
    sourceUid: proven ?? (isText(values.source) ? values.source : null),
    destination: isText(values.destination) ? values.destination : UNBOUND_CLAIM_DESTINATION,
    mintedAt: now,
  };
}
```

- [ ] **Step 4: Run the tests to verify they pass, with full coverage**

Run: `npx jest src/services/__tests__/pendingMergeClaims.test.ts --coverage --collectCoverageFrom=src/services/pendingMergeClaims.ts`
Expected: PASS; 100% on `pendingMergeClaims.ts`. Then `npm run typecheck`: clean.

- [ ] **Step 5: Commit**

```bash
jj commit -m "feat(goodparts): pending merge claims as a bounded list (GOO-579)"
```

---

### Task 3: `combineClaimOutcomes`

**Files:**
- Modify: `src/services/mergeClaimOutcome.ts` (add one export at the end)
- Test: `src/services/__tests__/mergeClaimOutcome.test.ts` (add one `describe` block)

**Interfaces:**
- Consumes: `PendingClaimOutcome` (existing, same file).
- Produces: `function combineClaimOutcomes(outcomes: readonly PendingClaimOutcome[]): PendingClaimOutcome`

- [ ] **Step 1: Write the failing test**

Append to `src/services/__tests__/mergeClaimOutcome.test.ts`, and add `combineClaimOutcomes`
to that file's existing import from `'../mergeClaimOutcome'`:

```ts
describe('combineClaimOutcomes', () => {
  const kept = { kind: 'kept', reason: 'error' } as const;
  const spent = { kind: 'spent', reason: 'claim_not_found' } as const;
  const merged = { kind: 'merged' } as const;
  const held = { kind: 'held', reason: 'destination' } as const;
  const none = { kind: 'none' } as const;

  it('is none for an empty pass', () => {
    expect(combineClaimOutcomes([])).toEqual(none);
  });

  it('ranks kept over spent over merged over held over none', () => {
    expect(combineClaimOutcomes([merged, kept, spent])).toBe(kept);
    expect(combineClaimOutcomes([merged, held, spent])).toBe(spent);
    expect(combineClaimOutcomes([held, merged])).toBe(merged);
    expect(combineClaimOutcomes([none, held])).toBe(held);
  });

  it('keeps the first of two outcomes of the same kind', () => {
    const later = { kind: 'held', reason: 'not-permanent' } as const;
    expect(combineClaimOutcomes([held, later])).toBe(held);
  });

  it('passes a busy outcome through at the lowest rank', () => {
    expect(combineClaimOutcomes([{ kind: 'busy' }])).toEqual({ kind: 'busy' });
    expect(combineClaimOutcomes([{ kind: 'busy' }, none])).toEqual(none);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest src/services/__tests__/mergeClaimOutcome.test.ts -t combineClaimOutcomes`
Expected: FAIL: `combineClaimOutcomes is not a function`.

- [ ] **Step 3: Implement**

Append to `src/services/mergeClaimOutcome.ts`:

```ts
/**
 * One outcome for a redeem pass that settled several claims (GOO-579), for callers that take one.
 * `kept` ranks first, so a claim still owed a retry keeps the follow-up chain running; then what
 * the user must hear about (`spent`), then success, then nothing to do. Ties keep the first.
 */
const OUTCOME_RANK: Record<PendingClaimOutcome['kind'], number> = {
  kept: 5,
  spent: 4,
  merged: 3,
  held: 2,
  none: 1,
  busy: 0,
};

export function combineClaimOutcomes(outcomes: readonly PendingClaimOutcome[]): PendingClaimOutcome {
  return outcomes.reduce<PendingClaimOutcome>(
    (best, next) => (OUTCOME_RANK[next.kind] > OUTCOME_RANK[best.kind] ? next : best),
    outcomes[0] ?? { kind: 'none' },
  );
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx jest src/services/__tests__/mergeClaimOutcome.test.ts --coverage --collectCoverageFrom=src/services/mergeClaimOutcome.ts`
Expected: PASS; `mergeClaimOutcome.ts` stays at 100%. Then `npm run typecheck`: clean.

- [ ] **Step 5: Commit**

```bash
jj commit -m "feat(goodparts): combine the outcomes of a multi-claim redeem pass (GOO-579)"
```

---

### Task 4: `pendingClaimStore.ts`, load and save with the legacy migration

**Files:**
- Create: `src/services/pendingClaimStore.ts`
- Test: `src/services/__tests__/pendingClaimStore.test.ts`

**Interfaces:**
- Consumes: `ClaimSecureStore`, `DurableWrite` (Task 1); `PENDING_MERGE_CLAIMS_KEY`,
  `LEGACY_CLAIM_KEYS`, `parsePendingClaims`, `serializePendingClaims`,
  `claimFromLegacyKeys`, `PendingMergeClaim` (Task 2); `MAX_CHUNK_BYTES` from
  `src/services/secureSessionChunks.ts`.
- Produces:
  - `interface LegacyClaimStorage { get(key: string): Promise<string | null>; remove(key: string): Promise<void> }`
  - `type LoadedClaims = { readonly ok: true; readonly claims: readonly PendingMergeClaim[] } | { readonly ok: false }`
  - `interface PendingClaimStore { load(): Promise<LoadedClaims>; save(claims): Promise<DurableWrite> }`
  - `function createPendingClaimStore(deps: { secure: ClaimSecureStore; legacy: LegacyClaimStorage; now: () => number }): PendingClaimStore`

- [ ] **Step 1: Write the failing tests**

`src/services/__tests__/pendingClaimStore.test.ts`:

```ts
import type { ClaimSecureStore } from '../claimSecureStore';
import { encodeClaimOrigin } from '../mergedTakeOwners';
import {
  LEGACY_CLAIM_KEYS,
  PENDING_MERGE_CLAIMS_KEY,
  parsePendingClaims,
  serializePendingClaims,
  type PendingMergeClaim,
} from '../pendingMergeClaims';
import { createPendingClaimStore, type LegacyClaimStorage } from '../pendingClaimStore';

const NOW = 5_000_000;

function claim(token: string): PendingMergeClaim {
  return { token, sourceUid: `src-${token}`, destination: 'perm-b', mintedAt: NOW - 1000 };
}

function fakeSecure(over: Partial<ClaimSecureStore> = {}): ClaimSecureStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    write: jest.fn(async (k: string, v: string) => {
      data.set(k, v);
      return 'durable' as const;
    }),
    read: jest.fn(async (k: string) => ({ ok: true as const, value: data.get(k) ?? null })),
    remove: jest.fn(async (k: string) => {
      data.delete(k);
      return 'durable' as const;
    }),
    ...over,
  };
}

function fakeLegacy(values: Record<string, string> = {}): LegacyClaimStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(values));
  return {
    data,
    get: jest.fn(async (k: string) => data.get(k) ?? null),
    remove: jest.fn(async (k: string) => {
      data.delete(k);
    }),
  };
}

const LEGACY = {
  [LEGACY_CLAIM_KEYS.token]: 'tok',
  [LEGACY_CLAIM_KEYS.destination]: 'perm-b',
  [LEGACY_CLAIM_KEYS.source]: 'anon-a',
  [LEGACY_CLAIM_KEYS.origin]: encodeClaimOrigin('tok', 'anon-a'),
};

describe('load', () => {
  it('returns the stored list when no legacy claim exists', async () => {
    const secure = fakeSecure();
    secure.data.set(PENDING_MERGE_CLAIMS_KEY, serializePendingClaims([claim('a')]));
    const store = createPendingClaimStore({ secure, legacy: fakeLegacy(), now: () => NOW });
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [claim('a')] });
    expect(secure.write).not.toHaveBeenCalled();
  });

  it('returns an empty list when nothing is stored', async () => {
    const store = createPendingClaimStore({ secure: fakeSecure(), legacy: fakeLegacy(), now: () => NOW });
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [] });
  });

  it('fails when the record cannot be read, without touching legacy keys', async () => {
    const legacy = fakeLegacy(LEGACY);
    const secure = fakeSecure({ read: jest.fn(async () => ({ ok: false as const })) });
    const store = createPendingClaimStore({ secure, legacy, now: () => NOW });
    await expect(store.load()).resolves.toEqual({ ok: false });
    expect(legacy.get).not.toHaveBeenCalled();
  });

  it('migrates a legacy claim into the list, then removes the four legacy keys', async () => {
    const secure = fakeSecure();
    secure.data.set(PENDING_MERGE_CLAIMS_KEY, serializePendingClaims([claim('a')]));
    const legacy = fakeLegacy(LEGACY);
    const store = createPendingClaimStore({ secure, legacy, now: () => NOW });

    const migrated = { token: 'tok', sourceUid: 'anon-a', destination: 'perm-b', mintedAt: NOW };
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [claim('a'), migrated] });
    expect(parsePendingClaims(secure.data.get(PENDING_MERGE_CLAIMS_KEY) ?? null)).toEqual([claim('a'), migrated]);
    expect(legacy.data.size).toBe(0);
    expect(legacy.remove).toHaveBeenCalledTimes(4);
  });

  it('does not add a legacy claim twice when the list already holds its token', async () => {
    const secure = fakeSecure();
    const existing = { ...claim('tok'), destination: 'perm-b' };
    secure.data.set(PENDING_MERGE_CLAIMS_KEY, serializePendingClaims([existing]));
    const store = createPendingClaimStore({ secure, legacy: fakeLegacy(LEGACY), now: () => NOW });
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [existing] });
  });

  it('fails, and keeps the legacy keys, when the migrated list is not durable', async () => {
    const legacy = fakeLegacy(LEGACY);
    const secure = fakeSecure({ write: jest.fn(async () => 'not-durable' as const) });
    const store = createPendingClaimStore({ secure, legacy, now: () => NOW });
    await expect(store.load()).resolves.toEqual({ ok: false });
    expect(legacy.remove).not.toHaveBeenCalled();
    expect(legacy.data.size).toBe(4);
  });

  it('discards an empty legacy token, without writing', async () => {
    const legacy = fakeLegacy({ ...LEGACY, [LEGACY_CLAIM_KEYS.token]: '' });
    const secure = fakeSecure();
    const store = createPendingClaimStore({ secure, legacy, now: () => NOW });
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [] });
    expect(secure.write).not.toHaveBeenCalled();
    expect(legacy.data.size).toBe(0);
  });

  it('removes legacy keys that describe no claim, without writing', async () => {
    const legacy = fakeLegacy({ [LEGACY_CLAIM_KEYS.destination]: 'perm-b' });
    const secure = fakeSecure();
    const store = createPendingClaimStore({ secure, legacy, now: () => NOW });
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [] });
    expect(secure.write).not.toHaveBeenCalled();
    expect(legacy.data.size).toBe(0);
  });
});

describe('save', () => {
  it('writes the serialized list', async () => {
    const secure = fakeSecure();
    const store = createPendingClaimStore({ secure, legacy: fakeLegacy(), now: () => NOW });
    await expect(store.save([claim('a')])).resolves.toBe('durable');
    expect(secure.write).toHaveBeenCalledWith(PENDING_MERGE_CLAIMS_KEY, serializePendingClaims([claim('a')]));
  });

  it('refuses, without writing, a list too large for one SecureStore value', async () => {
    const secure = fakeSecure();
    const store = createPendingClaimStore({ secure, legacy: fakeLegacy(), now: () => NOW });
    const huge = { ...claim('a'), token: 'x'.repeat(2000) };
    await expect(store.save([huge])).resolves.toBe('not-durable');
    expect(secure.write).not.toHaveBeenCalled();
  });

  it('passes a write that is not durable through', async () => {
    const secure = fakeSecure({ write: jest.fn(async () => 'not-durable' as const) });
    const store = createPendingClaimStore({ secure, legacy: fakeLegacy(), now: () => NOW });
    await expect(store.save([])).resolves.toBe('not-durable');
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx jest src/services/__tests__/pendingClaimStore.test.ts`
Expected: FAIL: `Cannot find module '../pendingClaimStore'`.

- [ ] **Step 3: Write the implementation**

`src/services/pendingClaimStore.ts`:

```ts
/**
 * Loads and saves the pending merge claims (GOO-579, GOO-582).
 *
 * The list lives in one SecureStore value written through claimSecureStore, so a save is either
 * confirmed on disk or reported as not durable. It is written unchunked, so a list larger than one
 * SecureStore value is refused rather than split across writes that could land apart.
 *
 * The first load after this ships migrates a claim from the four legacy keys. Those were written in
 * chunked form by the session adapter, so they are read and removed through it (`legacy`). They are
 * removed only after the migrated list is durable; a migration that fails leaves them for the next
 * load, and reports the store unreadable meanwhile.
 */
import type { ClaimSecureStore, DurableWrite } from './claimSecureStore';
import {
  claimFromLegacyKeys,
  LEGACY_CLAIM_KEYS,
  parsePendingClaims,
  PENDING_MERGE_CLAIMS_KEY,
  serializePendingClaims,
  type PendingMergeClaim,
} from './pendingMergeClaims';
import { MAX_CHUNK_BYTES } from './secureSessionChunks';

export interface LegacyClaimStorage {
  get(key: string): Promise<string | null>;
  remove(key: string): Promise<void>;
}

export type LoadedClaims =
  | { readonly ok: true; readonly claims: readonly PendingMergeClaim[] }
  | { readonly ok: false };

export interface PendingClaimStore {
  load(): Promise<LoadedClaims>;
  save(claims: readonly PendingMergeClaim[]): Promise<DurableWrite>;
}

const LEGACY_KEYS = Object.values(LEGACY_CLAIM_KEYS);

/** UTF-8 byte length, the unit SecureStore's size limit is measured in. */
function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export function createPendingClaimStore(deps: {
  secure: ClaimSecureStore;
  legacy: LegacyClaimStorage;
  now: () => number;
}): PendingClaimStore {
  const { secure, legacy, now } = deps;

  async function save(claims: readonly PendingMergeClaim[]): Promise<DurableWrite> {
    const value = serializePendingClaims(claims);
    if (byteLength(value) > MAX_CHUNK_BYTES) return 'not-durable';
    return secure.write(PENDING_MERGE_CLAIMS_KEY, value);
  }

  async function removeLegacyKeys(): Promise<void> {
    for (const key of LEGACY_KEYS) await legacy.remove(key);
  }

  async function load(): Promise<LoadedClaims> {
    const stored = await secure.read(PENDING_MERGE_CLAIMS_KEY);
    if (!stored.ok) return { ok: false };
    const claims = parsePendingClaims(stored.value);

    const token = await legacy.get(LEGACY_CLAIM_KEYS.token);
    if (token === null) {
      // The other three legacy keys mean nothing without a token. Remove any that a partial clear
      // left behind; in the common case all four are absent and nothing is written.
      const leftovers = await Promise.all(LEGACY_KEYS.map((key) => legacy.get(key)));
      if (leftovers.some((value) => value !== null)) await removeLegacyKeys();
      return { ok: true, claims };
    }
    const migrated = claimFromLegacyKeys(
      {
        token,
        destination: await legacy.get(LEGACY_CLAIM_KEYS.destination),
        source: await legacy.get(LEGACY_CLAIM_KEYS.source),
        origin: await legacy.get(LEGACY_CLAIM_KEYS.origin),
      },
      now(),
    );
    if (!migrated || claims.some((c) => c.token === migrated.token)) {
      await removeLegacyKeys();
      return { ok: true, claims };
    }
    const next = [...claims, migrated];
    if ((await save(next)) !== 'durable') return { ok: false };
    await removeLegacyKeys();
    return { ok: true, claims: next };
  }

  return { load, save };
}
```

- [ ] **Step 4: Run the tests to verify they pass, with full coverage**

Run: `npx jest src/services/__tests__/pendingClaimStore.test.ts --coverage --collectCoverageFrom=src/services/pendingClaimStore.ts`
Expected: PASS; 100% on `pendingClaimStore.ts`. Then `npm run typecheck`: clean.

- [ ] **Step 5: Commit**

```bash
jj commit -m "feat(goodparts): load and save pending merge claims, migrating the legacy slot (GOO-579)"
```

---

### Task 5: `auth.ts` redeems every stored claim

At the end of this task, **mint still writes the four legacy keys** (Task 6 changes that). The
redeem path migrates them on its first load, so the app works at every commit.

**Files:**
- Modify: `src/supabase/auth.ts`: imports; replace `clearMergeClaim` (about lines 252-266);
  `hasPendingMergeClaim` (about 305-327); `redeemStoredClaim` (about 483-569).
- Modify: `src/supabase/__tests__/authMergedTakes.test.ts`: add a native SecureStore fake,
  adapt the redeem tests, and add new ones.

**Interfaces:**
- Consumes: `createClaimSecureStore` (Task 1); `oldestFirst`, `bindPendingClaim`,
  `removePendingClaim`, `PendingMergeClaim`, `PENDING_MERGE_CLAIMS_KEY`,
  `serializePendingClaims`, `parsePendingClaims` (Task 2); `combineClaimOutcomes` (Task 3);
  `createPendingClaimStore` (Task 4).
- Produces, inside `auth.ts` (module-private, used again by Task 6):
  - `const pendingClaims: PendingClaimStore`
  - `async function removeClaim(token: string): Promise<void>`
  - `async function bindClaim(token: string, uid: string): Promise<DurableWrite>`

- [ ] **Step 1: Adapt the harness and write the failing tests**

In `src/supabase/__tests__/authMergedTakes.test.ts`:

1. Add a native SecureStore fake beside `mockSecure`, and mock `expo-secure-store` with it:

```ts
const mockNative = new Map<string, string>();
/** Native SecureStore writes the fake drops, as a keychain that accepts a set and keeps nothing. */
const mockNativeDropsWrites = { value: false };
/** Native SecureStore calls that throw. */
const mockNativeThrows = { value: false };

jest.mock('expo-secure-store', () => ({
  AFTER_FIRST_UNLOCK: 'AFTER_FIRST_UNLOCK',
  setItemAsync: async (key: string, value: string) => {
    if (mockNativeThrows.value) throw new Error('keystore');
    mockOrder.push(`native set ${key}`);
    if (!mockNativeDropsWrites.value) mockNative.set(key, value);
  },
  getItemAsync: async (key: string) => {
    if (mockNativeThrows.value) throw new Error('keystore');
    return mockNative.get(key) ?? null;
  },
  deleteItemAsync: async (key: string) => {
    mockNative.delete(key);
  },
}));
```

   In `beforeEach`, add `mockNative.clear(); mockNativeDropsWrites.value = false; mockNativeThrows.value = false;`.

2. Add helpers:

```ts
import { parsePendingClaims, serializePendingClaims, type PendingMergeClaim } from '../../services/pendingMergeClaims';

const CLAIMS_KEY = 'goodparts.pendingMergeClaims.v1';

function storedClaims(): readonly PendingMergeClaim[] {
  return parsePendingClaims(mockNative.get(CLAIMS_KEY) ?? null);
}

function storeClaims(claims: readonly PendingMergeClaim[]): void {
  mockNative.set(CLAIMS_KEY, serializePendingClaims(claims));
}

function listClaim(token: string, over: Partial<PendingMergeClaim> = {}): PendingMergeClaim {
  return { token, sourceUid: 'anon-a', destination: 'perm-b', mintedAt: Date.now(), ...over };
}
```

3. Adapt the four redeem tests that use `storeClaim()` (the legacy keys). They now exercise
   the migration, so:
   - "re-owns the takes of the account the claim was minted from…": replace
     `expect(mockOrder.indexOf('adopt merged')).toBeLessThan(mockOrder.indexOf(\`remove ${CLAIM_KEY}\`))`
     and `expect(mockOrder).toContain(\`remove ${ORIGIN_KEY}\`)` with:
     ```ts
     expect(mockOrder.indexOf('adopt merged')).toBeLessThan(mockOrder.lastIndexOf(`native set ${CLAIMS_KEY}`));
     expect(storedClaims()).toEqual([]);
     ```
     Keep `expect([...mockSecure.keys()]).toEqual([])`: migration removed the legacy keys.
   - "re-owns nothing when the origin record is another claim's…": the migrated claim now takes
     its source from the advisory source key (`anon-a`). The test's point was an unproven
     source; make it unproven by also deleting the source key before loading:
     `storeClaim(encodeClaimOrigin('older-token', 'anon-old')); mockSecure.delete(SOURCE_KEY);`.
     Replace `expect(mockSecure.has(CLAIM_KEY)).toBe(false)` with `expect(storedClaims()).toEqual([])`.
   - "reports a re-own whose merge list did not persist…": replace the last assertion with
     `expect(storedClaims()).toEqual([])`.
   - "re-owns nothing for a claim held for another account": replace
     `expect(mockSecure.get(ORIGIN_KEY)).toBe(encodeClaimOrigin('tok', 'anon-a'))` with
     `expect(storedClaims()).toEqual([expect.objectContaining({ token: 'tok', sourceUid: 'anon-a', destination: 'perm-b' })])`.

4. Add a new `describe` block:

```ts
describe('several stored claims (GOO-579)', () => {
  it('redeems the claim bound to this account and keeps the one bound to another', async () => {
    storeClaims([listClaim('tok-b'), listClaim('tok-c', { sourceUid: 'anon-c', destination: 'perm-c' })]);
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'merged',
    });

    expect(mockClaimAnonymousData.mock.calls.map(([token]) => token)).toEqual(['tok-b']);
    expect(storedClaims().map((c) => c.token)).toEqual(['tok-c']);
  });

  it('attempts every claim for this account, and keeps the one whose attempt failed', async () => {
    const older = listClaim('tok-1', { mintedAt: Date.now() - 1000 });
    storeClaims([listClaim('tok-2'), older]);
    mockClaimAnonymousData
      .mockRejectedValueOnce(new Error('something else went wrong'))
      .mockResolvedValueOnce(undefined);
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'kept',
      reason: 'error',
    });

    expect(mockClaimAnonymousData.mock.calls.map(([token]) => token)).toEqual(['tok-1', 'tok-2']);
    expect(storedClaims().map((c) => c.token)).toEqual(['tok-1']);
  });

  it('binds an unbound claim before redeeming it, and holds it when the bind is not durable', async () => {
    storeClaims([listClaim('tok', { destination: 'unbound' })]);
    mockNativeDropsWrites.value = true;
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'held',
      reason: 'destination-unknown',
    });
    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
  });

  it('holds, attempting nothing, when the store cannot be read', async () => {
    storeClaims([listClaim('tok')]);
    mockNativeThrows.value = true;
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'held',
      reason: 'destination-unknown',
    });
    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
  });

  it('keeps the legacy keys when their migration is not durable', async () => {
    storeClaim();
    mockNativeDropsWrites.value = true;
    const auth = loadAuth();

    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-b', 'foreground')).resolves.toEqual({
      kind: 'held',
      reason: 'destination-unknown',
    });
    expect(mockSecure.get(CLAIM_KEY)).toBe('tok');
    expect(mockClaimAnonymousData).not.toHaveBeenCalled();
  });

  it('answers hasPendingMergeClaim from the list', async () => {
    const auth = loadAuth();
    await expect(auth.hasPendingMergeClaim()).resolves.toBe(false);
    storeClaims([listClaim('tok')]);
    await expect(auth.hasPendingMergeClaim()).resolves.toBe(true);
  });
});
```

   The redeem test for `unbound` needs the live session to be a proven permanent `perm-b`
   (the `beforeEach` default `getSession` gives `PERM_B`, `is_anonymous: false`), so the
   verdict is `redeem-and-bind`.

- [ ] **Step 2: Run to verify the new and adapted tests fail**

Run: `npx jest src/supabase/__tests__/authMergedTakes.test.ts`
Expected: FAIL. The adapted redeem tests fail (nothing reaches `mockNative`), and the new
"several stored claims" tests fail (only the legacy slot is read). The three sign-in tests
still pass: mint is unchanged.

- [ ] **Step 3: Rewire the redeem side of `auth.ts`**

1. Imports. Add:

```ts
import { createClaimSecureStore, type DurableWrite } from '../services/claimSecureStore';
import { createPendingClaimStore } from '../services/pendingClaimStore';
import {
  bindPendingClaim,
  oldestFirst,
  removePendingClaim,
  type PendingMergeClaim,
} from '../services/pendingMergeClaims';
```

   Add `combineClaimOutcomes` to the existing import from `'../services/mergeClaimOutcome'`.
   Remove `claimOriginSource` from the existing import from `'../services/mergedTakeOwners'`
   once no code in `auth.ts` uses it. It is still used by the mint until Task 6, so leave it
   in this task.

2. Below `claimTokens`, add the store and two helpers, and replace `clearMergeClaim`. Keep
   `clearMergeClaim` for now: the mint still calls it and still writes the legacy keys until
   Task 6.

```ts
/**
 * The pending merge claims, one list in one SecureStore value (GOO-579, GOO-582). Every load and
 * save happens under mergeClaimGate. The legacy single-claim keys are read and removed through the
 * session adapter, which wrote them.
 */
const pendingClaims = createPendingClaimStore({
  secure: createClaimSecureStore(undefined, undefined, (op, failure) =>
    Sentry.captureMessage('merge claim storage failed', {
      level: 'warning',
      tags: { flow: 'mergeClaimStorage', op, failure },
    }),
  ),
  legacy: {
    get: (key) => secureSessionStorage.getItem(key),
    remove: (key) => secureSessionStorage.removeItem(key),
  },
  now: Date.now,
});

/**
 * Best-effort removal of one claim. The caller has already decided; a claim left behind is spent
 * anyway, and the redeem path treats it as such. The store reports a failure itself.
 */
async function removeClaim(token: string): Promise<void> {
  const loaded = await pendingClaims.load();
  if (!loaded.ok) return;
  await pendingClaims.save(removePendingClaim(loaded.claims, token));
}

/** Records the account a claim may be redeemed into. Only a durable result counts. */
async function bindClaim(token: string, uid: string): Promise<DurableWrite> {
  const loaded = await pendingClaims.load();
  if (!loaded.ok) return 'not-durable';
  return pendingClaims.save(bindPendingClaim(loaded.claims, token, uid));
}
```

3. Replace the body of `hasPendingMergeClaim` (keep its doc comment's first paragraph, and
   replace the "Deliberately not raced…" comment, which no longer applies):

```ts
export async function hasPendingMergeClaim(): Promise<boolean> {
  const release = mergeClaimGate.tryAcquire();
  if (!release) return true;
  try {
    // Every store call is bounded by claimSecureStore's deadline. An unreadable store still has a
    // claim in play as far as the caller can know.
    const loaded = await pendingClaims.load();
    return !loaded.ok || loaded.claims.length > 0;
  } catch {
    return true;
  } finally {
    release();
  }
}
```

4. Replace `redeemStoredClaim` with a pass over the list, plus `redeemOneClaim`, which is the
   old body applied to one claim. Keep every existing comment in the moved body that still
   applies:

```ts
async function redeemStoredClaim(
  isStillCurrent: () => boolean,
  expectedUid: string,
  caller: MergeClaimCaller,
): Promise<PendingClaimOutcome> {
  const loaded = await pendingClaims.load();
  // Unreadable is not empty: a claim may be there, and guessing would risk the wrong account.
  if (!loaded.ok) return { kind: 'held', reason: 'destination-unknown' };
  if (loaded.claims.length === 0) return { kind: 'none' };
  const outcomes: PendingClaimOutcome[] = [];
  // Oldest first, one at a time, all under the gate this caller holds (GOO-579).
  for (const claim of oldestFirst(loaded.claims)) {
    const outcome = await redeemOneClaim(claim, isStillCurrent, expectedUid, caller);
    outcomes.push(outcome);
    // The account changed under us: nothing more may be attempted for the old one.
    if (outcome.kind === 'held' && outcome.reason === 'session-moved') break;
  }
  return combineClaimOutcomes(outcomes);
}

async function redeemOneClaim(
  claim: PendingMergeClaim,
  isStillCurrent: () => boolean,
  expectedUid: string,
  caller: MergeClaimCaller,
): Promise<PendingClaimOutcome> {
  const claimToken = claim.token;
  const claimSourceUid = claim.sourceUid;
  // The source travels with its token in one record, so it proves which account's queued takes a
  // redemption re-owns (GOO-526). Null only for a migrated claim with no provable source.
  const originSourceUid = claim.sourceUid;
  const verdict = await pendingClaimVerdict(claim.destination, expectedUid, readLiveSessionUser);
  if (verdict === 'hold-destination') return { kind: 'held', reason: 'destination' };
  if (verdict === 'hold-unknown') return { kind: 'held', reason: 'destination-unknown' };
  if (verdict === 'hold-not-permanent') return { kind: 'held', reason: 'not-permanent' };
  // (keep the existing isStillCurrent comment block here)
  if (!isStillCurrent()) return { kind: 'held', reason: 'session-moved' };
  if (verdict === 'redeem-and-bind') {
    // Bound to the account just proven to hold it, before the attempt, so a failed attempt leaves
    // it bound. A bind that is not durable attempts nothing, and the claim holds for a retry.
    if ((await bindClaim(claimToken, expectedUid)) !== 'durable') {
      return { kind: 'held', reason: 'destination-unknown' };
    }
  }
  // ... the rest of the old body unchanged from `const redeemed = await redeemWithDeadline(...)`
  // to `return outcome;`, except both
  //   `await claimTokens.settleAndClear(claimToken, clearMergeClaim);`
  // become
  //   `await claimTokens.settleAndClear(claimToken, () => removeClaim(claimToken));`
}
```

   Transcribe the remainder of the old body exactly as it stands in the file (the
   `redeemWithDeadline` call, the merged branch, the `classifyClaimFailure` /
   `outcomeForFailure` / spent / report block), with only the `settleAndClear` change above.

- [ ] **Step 4: Run the tests**

Run: `npx jest src/supabase/__tests__/authMergedTakes.test.ts`
Expected: PASS: every adapted and new redeem test, and the three unchanged sign-in tests.

Then run the suites that exercise the store and retry wiring:
`npx jest src/store src/components/settings/__tests__/SignInScreen.test.tsx src/services/__tests__/recordingMergeRestamp.test.ts`
Expected: PASS. If any of them mocks `../supabase/auth` internals or the legacy keys and now
fails, fix the test to the new storage the same way as above, and report which.

`npm run typecheck`: clean.

- [ ] **Step 5: Commit**

```bash
jj commit -m "feat(goodparts): redeem every stored merge claim, not one slot (GOO-579)"
```

---

### Task 6: `auth.ts` mints into the list, with confirmed writes

**Files:**
- Modify: `src/supabase/auth.ts`: the stored-claim block in `signInToExistingAccount` (about
  lines 798-878), the `step()` catch after `adoptOwnerlessTakesFor` (about 889-894), the
  destination write after the switch (about 911-914), `failedSwitchError` (about 968-991) and
  its three call sites, and the legacy constants and `clearMergeClaim`, which are deleted.
- Modify: `src/supabase/__tests__/authMergedTakes.test.ts`: adapt the sign-in tests, add new ones.
- Create: `src/__tests__/mergeClaimStorageContract.test.ts`

**Interfaces:**
- Consumes: `pendingClaims`, `removeClaim`, `bindClaim` (Task 5); `addPendingClaim` (Task 2).
- Produces: nothing new.

- [ ] **Step 1: Write the failing tests**

1. In `authMergedTakes.test.ts`, adapt the sign-in `describe`:
   - "mints with an origin record, stamps ownerless takes before the switch, and re-owns
     takes after the redeem": rename to "mints into the claim list, stamps ownerless takes
     before the switch, and re-owns takes after the redeem". Replace
     `expect(at(\`set ${ORIGIN_KEY}\`)).toBeLessThan(at('adopt ownerless'))` with
     `expect(at(\`native set ${CLAIMS_KEY}\`)).toBeLessThan(at('adopt ownerless'))`, and
     `expect(at('adopt merged')).toBeLessThan(mockOrder.lastIndexOf(\`remove ${CLAIM_KEY}\`))`
     with `expect(at('adopt merged')).toBeLessThan(mockOrder.lastIndexOf(\`native set ${CLAIMS_KEY}\`))`.
     Keep `expect([...mockSecure.keys()]).toEqual([])` and add `expect(storedClaims()).toEqual([])`.
   - Delete "signs in anyway when the origin record does not persist, and re-owns from the
     ledger". The origin record no longer exists; its replacement is the refusal test below.
   - "re-owns the takes when a later attempt in this process finds the deferred claim
     consumed": replace `expect(mockSecure.has(CLAIM_KEY)).toBe(false)` with
     `expect(storedClaims()).toEqual([])`.

2. Add:

```ts
describe('minting into the claim list (GOO-579, GOO-582)', () => {
  it('keeps a claim deferred for another account when a new one is minted', async () => {
    // Deferred earlier: minted from anon-old, held for perm-c.
    storeClaims([listClaim('tok-c', { sourceUid: 'anon-old', destination: 'perm-c' })]);
    existingAccountSignIn();
    mockClaimAnonymousData.mockResolvedValue(undefined);
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).resolves.toEqual(PERM_B);

    // The new claim for perm-b redeemed and left; the old one is untouched for perm-c.
    expect(storedClaims()).toEqual([
      expect.objectContaining({ token: 'tok-c', sourceUid: 'anon-old', destination: 'perm-c' }),
    ]);

    // perm-c's own later attempt redeems it.
    mockSupabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: 'perm-c', is_anonymous: false } } },
      error: null,
    });
    await expect(auth.redeemPendingMergeClaim(() => true, 'perm-c', 'foreground')).resolves.toEqual({
      kind: 'merged',
    });
    expect(storedClaims()).toEqual([]);
  });

  it('records the destination durably after the switch, before the redeem', async () => {
    existingAccountSignIn();
    mockClaimAnonymousData.mockImplementation(async () => {
      expect(storedClaims()).toEqual([expect.objectContaining({ token: 'tok', destination: 'perm-b' })]);
    });
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).resolves.toEqual(PERM_B);
    expect(mockClaimAnonymousData).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['dropped', () => { mockNativeDropsWrites.value = true; }],
    ['refused', () => { mockNativeThrows.value = true; }],
  ])('refuses the sign-in when the claim write is %s, before any switch', async (_label, breakStorage) => {
    storeClaims([listClaim('tok-c', { destination: 'perm-c' })]);
    const before = mockNative.get(CLAIMS_KEY);
    existingAccountSignIn();
    breakStorage();
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'AnonymousDataWouldBeLostError' });
    expect(mockOrder).not.toContain('switch');
    expect(mockNative.get(CLAIMS_KEY)).toBe(before);
  });

  it('refuses the sign-in when four live claims are already held', async () => {
    storeClaims(['t1', 't2', 't3', 't4'].map((t) => listClaim(t, { destination: `perm-${t}` })));
    existingAccountSignIn();
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'AnonymousDataWouldBeLostError' });
    expect(mockOrder).not.toContain('switch');
    expect(storedClaims()).toHaveLength(4);
  });

  it('never writes the legacy single-claim keys', async () => {
    existingAccountSignIn();
    mockClaimAnonymousData.mockRejectedValue(new Error('Failed to fetch'));
    const auth = loadAuth();

    await expect(auth.nativeSignIn('apple')).rejects.toMatchObject({ name: 'AnonymousDataMergeDeferredError' });
    expect(mockOrder.filter((step) => step.startsWith('set '))).toEqual([]);
    expect(storedClaims()).toEqual([expect.objectContaining({ token: 'tok', destination: 'perm-b' })]);
  });
});
```

   `mockNativeThrows` makes the store's first `load` fail, which the mint treats like a write
   that is not durable. Both refuse.

3. Create `src/__tests__/mergeClaimStorageContract.test.ts`:

```ts
/**
 * auth.ts is outside the coverage gate. These pin, from its source, that merge claims are stored
 * only through the durable claim store (GOO-582): no claim key is written through the session
 * adapter, which swallows failed writes, and the single-slot keys are gone from it (GOO-579).
 */
import { readFileSync } from 'fs';
import path from 'path';

const AUTH = path.join(__dirname, '..', 'supabase', 'auth.ts');
const source = readFileSync(AUTH, 'utf8');

describe('merge-claim storage in auth.ts', () => {
  it('never writes through the session adapter', () => {
    expect(source).not.toMatch(/secureSessionStorage\.setItem/);
  });

  it('names no single-claim key', () => {
    expect(source).not.toMatch(/goodparts\.pendingMergeClaim(Destination|Source|Origin)?['.]/);
    expect(source).not.toMatch(/MERGE_CLAIM_(KEY|DESTINATION_KEY|SOURCE_KEY|ORIGIN_KEY)/);
  });

  it('stores claims through the pending claim store', () => {
    expect(source).toMatch(/createPendingClaimStore\(/);
    expect(source).toMatch(/createClaimSecureStore\(/);
  });
});
```

   If the repo's other static-source tests build the path differently (for example
   `secureStoreOptionsContract.test.ts`), follow that file's style.

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest src/supabase/__tests__/authMergedTakes.test.ts src/__tests__/mergeClaimStorageContract.test.ts`
Expected: FAIL. The minting tests fail (mint still writes the legacy keys), and the contract
test fails on `secureSessionStorage.setItem` and the `MERGE_CLAIM_*` names.

- [ ] **Step 3: Rewire the mint**

In `signInToExistingAccount`, replace everything from the comment
`// Set only once the new token is confirmed in place…` through the end of the catch that
throws `AnonymousDataWouldBeLostError` (the `tokenReplaced` block) with:

```ts
    // The claim is stored before the switch, as one entry in the pending list (GOO-579), and the
    // sign-in goes ahead only once that list is confirmed on disk (GOO-582). A list that cannot be
    // read or written, or one already holding MAX_PENDING_CLAIMS live claims, refuses the sign-in:
    // switching without a stored claim would strand the journal. Earlier claims, including ones
    // deferred for other accounts, are kept as they are.
    let saveAttempted = false;
    try {
      const loaded = await pendingClaims.load();
      if (!loaded.ok) throw new Error('pending merge claims unreadable');
      const added = addPendingClaim(
        loaded.claims,
        {
          token: claimToken,
          sourceUid,
          // Explicitly unbound until the switch succeeds; see pendingClaimVerdict (GOO-523).
          destination: UNBOUND_CLAIM_DESTINATION,
          mintedAt: mintStartedAt,
        },
        Date.now(),
      );
      if (added.full) throw new Error('pending merge claims full');
      saveAttempted = true;
      if ((await pendingClaims.save(added.list)) !== 'durable') {
        throw new Error('merge claim was not persisted');
      }
    } catch (e) {
      Sentry.captureException(toError(e), { tags: { flow: 'createMergeClaim' } });
      // A save that may have landed without confirming leaves this token unbound in the list. It
      // is retired, best-effort, so no later permanent session binds and redeems it; the claims
      // that were there before are untouched.
      if (saveAttempted) await removeClaim(claimToken);
      throw new AnonymousDataWouldBeLostError(strandedCount, strandedTakes);
    }
```

   Add `addPendingClaim` to the import from `'../services/pendingMergeClaims'`.

   In the `step()` catch that follows `adoptOwnerlessTakesFor`, replace
   `await clearMergeClaim();` with `await removeClaim(claimToken);`.

   Replace the destination write after the switch and its comment with:

```ts
    // Record where this claim is meant to go BEFORE trying to redeem it, so a refused or
    // interrupted redemption leaves it bound to this account (GOO-557). Confirmed now (GOO-582).
    // If it did not persist, the claim stays unbound, and only a session proven to be this
    // permanent account may redeem it; see pendingClaimVerdict (GOO-523).
    await bindClaim(claimToken, user.id);
```

   In the success branch, replace
   `await claimTokens.settleAndClear(claimToken, clearMergeClaim);` with
   `await claimTokens.settleAndClear(claimToken, () => removeClaim(claimToken));`.

   `failedSwitchError`: add a `claimToken: string` parameter after `sourceUid`, pass it at
   all three call sites (`failedSwitchError(sourceUid, claimToken, e)` and so on), replace
   `await clearMergeClaim();` with `await removeClaim(claimToken);`, and replace the
   `secureSessionStorage.setItem(MERGE_CLAIM_DESTINATION_KEY, live.id)` line with
   `await bindClaim(claimToken, live.id);`. Update its doc comment where it says "the claim"
   so it says "this sign-in's claim".

   Delete `clearMergeClaim`, `MERGE_CLAIM_KEY`, `MERGE_CLAIM_DESTINATION_KEY`,
   `MERGE_CLAIM_SOURCE_KEY` and their doc comments. Move the substance of their comments that
   still holds (why a destination exists, why it starts unbound) onto the
   `PendingMergeClaim.destination` field comment in `pendingMergeClaims.ts` if it is not
   already there. Remove the now-unused imports: `MERGE_CLAIM_ORIGIN_KEY`, `claimOriginSource`
   and `encodeClaimOrigin` from `'../services/mergedTakeOwners'`. Keep any other name that
   import still provides.

   Update the stale reference in `src/services/secureSessionChunks.ts` (the comment around line
   144 naming `goodparts.pendingMergeClaim` as an example key). Change the example to
   `goodparts.pendingMergeClaims.v1`, noting that the claim list is written by
   claimSecureStore, not this adapter. Leave the test that checks the legacy key strings are
   safe keys: the migration still reads them.

- [ ] **Step 4: Run the tests**

Run: `npx jest src/supabase/__tests__/authMergedTakes.test.ts src/__tests__/mergeClaimStorageContract.test.ts src/__tests__/secureStoreOptionsContract.test.ts`
Expected: PASS.

Then the full suite and checks:

```bash
npm test -- --coverage
npm run typecheck
npx @expo/fingerprint fingerprint:generate --platform ios | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).hash))'
```

Expected: every suite passes with the 100% global threshold met; typecheck clean; the
fingerprint hash equals the baseline the controller recorded before Task 1.

- [ ] **Step 5: Commit**

```bash
jj commit -m "feat(goodparts): mint merge claims into the durable list (GOO-579, GOO-582)"
```

---

### Task 7: File the follow-up and open the PR

**Files:** none.

- [ ] **Step 1: File the follow-up for the legacy constants**

```bash
linear-cli issues create "Remove the legacy single-slot merge-claim keys" --team GOO --description "Follow-up to GOO-579/GOO-582. pendingClaimStore.ts migrates a claim from the four legacy keys (goodparts.pendingMergeClaim, ...Destination, ...Source, ...Origin.v1) on first load. Once no install can still be running a build older than that change (at least one release after it, and more than an hour after the last such install updated, given the claim TTL), delete LEGACY_CLAIM_KEYS, claimFromLegacyKeys, the migration branch in pendingClaimStore.load, and encodeClaimOrigin/claimOriginSource/MERGE_CLAIM_ORIGIN_KEY in mergedTakeOwners.ts." --output json --compact --no-pager --quiet
```

- [ ] **Step 2: Comment on GOO-580**

```bash
linear-cli issues comment GOO-580 --body "GOO-579/GOO-582 replaced the single claim slot with a per-token list (src/services/pendingClaimStore.ts). deleteAccount can now remove exactly the claims whose sourceUid is the deleted account via removePendingClaim, instead of clearing a slot." --no-pager --quiet
```

- [ ] **Step 3: Push, open the PR, and arm auto-merge**

Write the PR body to `$TMPDIR/goo-582-pr.md` with these sections:
- **What:** the three new modules and what `auth.ts` now does.
- **Why:** the GOO-579 overwrite scenario and GOO-582's memory-cache read-backs, one short
  paragraph each.
- **Migration:** how a claim held by an old build is carried over.
- **Behaviour changes a user can see:** a fifth live claim, and a keychain that cannot
  confirm a write, both refuse the sign-in.
- **Test plan:** the commands from Task 6 Step 4, with their results.
- **Follow-ups:** the ticket from Step 1, and GOO-580.

End the body with `Closes GOO-579` and `Closes GOO-582`.

```bash
jj bookmark set nick/goo-582-claim-storage -r @-
jj git fetch
jj rebase -b nick/goo-582-claim-storage -d main@origin
jj git push --bookmark nick/goo-582-claim-storage
gh pr create --base main --head nick/goo-582-claim-storage \
  --title "fix(goodparts): per-token, durable merge-claim storage (GOO-579, GOO-582)" \
  --body-file "$TMPDIR/goo-582-pr.md"
gh pr merge --auto --squash
```
