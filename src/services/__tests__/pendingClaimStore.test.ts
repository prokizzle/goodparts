import type { ClaimSecureStore } from '../claimSecureStore';
import { encodeClaimOrigin } from '../mergedTakeOwners';
import {
  CLAIM_CLIENT_TTL_MS,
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

  it('migrates the claim when a failed first token read is followed by a live one, without wiping it', async () => {
    let tokenCalls = 0;
    const legacy: LegacyClaimStorage & { data: Map<string, string> } = {
      data: new Map(Object.entries(LEGACY)),
      get: jest.fn(async (key: string) => {
        if (key === LEGACY_CLAIM_KEYS.token) {
          tokenCalls += 1;
          if (tokenCalls === 1) return null;
        }
        return legacy.data.get(key) ?? null;
      }),
      remove: jest.fn(async (key: string) => {
        legacy.data.delete(key);
      }),
    };
    const secure = fakeSecure();
    const store = createPendingClaimStore({ secure, legacy, now: () => NOW });

    const migrated = { token: 'tok', sourceUid: 'anon-a', destination: 'perm-b', mintedAt: NOW };
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [migrated] });
    expect(parsePendingClaims(secure.data.get(PENDING_MERGE_CLAIMS_KEY) ?? null)).toEqual([migrated]);
    expect(legacy.data.size).toBe(0);
    expect(legacy.remove).toHaveBeenCalledTimes(4);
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

  it('returns a claim past the client TTL rather than pruning it, so a redeem attempt can still spend it (GOO-524)', async () => {
    const expired = { ...claim('old'), mintedAt: NOW - CLAIM_CLIENT_TTL_MS - 1 };
    const secure = fakeSecure();
    secure.data.set(PENDING_MERGE_CLAIMS_KEY, serializePendingClaims([expired]));
    const store = createPendingClaimStore({ secure, legacy: fakeLegacy(), now: () => NOW });
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [expired] });
    expect(secure.write).not.toHaveBeenCalled();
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

describe('skipping legacy reads once the legacy keys are gone', () => {
  it('makes no legacy.get calls on the second load after an empty-legacy first load', async () => {
    const secure = fakeSecure();
    const legacy = fakeLegacy();
    const store = createPendingClaimStore({ secure, legacy, now: () => NOW });

    await expect(store.load()).resolves.toEqual({ ok: true, claims: [] });
    expect(legacy.get).toHaveBeenCalled();
    jest.mocked(legacy.get).mockClear();

    await expect(store.load()).resolves.toEqual({ ok: true, claims: [] });
    expect(legacy.get).not.toHaveBeenCalled();
  });

  it('still reads the legacy keys on the next load after a failed migration', async () => {
    const legacy = fakeLegacy(LEGACY);
    const secure = fakeSecure({ write: jest.fn(async () => 'not-durable' as const) });
    const store = createPendingClaimStore({ secure, legacy, now: () => NOW });

    await expect(store.load()).resolves.toEqual({ ok: false });
    expect(legacy.get).toHaveBeenCalled();
    jest.mocked(legacy.get).mockClear();

    // The write is fixed for the retry.
    secure.write = jest.fn(async (k: string, v: string) => {
      secure.data.set(k, v);
      return 'durable' as const;
    });
    await expect(store.load()).resolves.toEqual({
      ok: true,
      claims: [{ token: 'tok', sourceUid: 'anon-a', destination: 'perm-b', mintedAt: NOW }],
    });
    expect(legacy.get).toHaveBeenCalled();
  });

  it('reads the legacy keys again after a load that found the store unreadable', async () => {
    const legacy = fakeLegacy();
    let readable = false;
    const secure = fakeSecure({
      read: jest.fn(async (k: string) => (readable ? { ok: true as const, value: secure.data.get(k) ?? null } : { ok: false as const })),
    });
    const store = createPendingClaimStore({ secure, legacy, now: () => NOW });

    await expect(store.load()).resolves.toEqual({ ok: false });
    expect(legacy.get).not.toHaveBeenCalled();

    readable = true;
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [] });
    expect(legacy.get).toHaveBeenCalled();
  });
});
