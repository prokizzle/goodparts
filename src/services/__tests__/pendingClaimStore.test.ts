import type { ClaimSecureStore } from '../claimSecureStore';
import {
  CLAIM_CLIENT_TTL_MS,
  PENDING_MERGE_CLAIMS_KEY,
  serializePendingClaims,
  type PendingMergeClaim,
} from '../pendingMergeClaims';
import { createPendingClaimStore } from '../pendingClaimStore';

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

describe('load', () => {
  it('returns the stored list', async () => {
    const secure = fakeSecure();
    secure.data.set(PENDING_MERGE_CLAIMS_KEY, serializePendingClaims([claim('a')]));
    const store = createPendingClaimStore({ secure });
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [claim('a')] });
  });

  it('returns an empty list when nothing is stored', async () => {
    const store = createPendingClaimStore({ secure: fakeSecure() });
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [] });
  });

  it('fails when the record cannot be read', async () => {
    const secure = fakeSecure({ read: jest.fn(async () => ({ ok: false as const })) });
    const store = createPendingClaimStore({ secure });
    await expect(store.load()).resolves.toEqual({ ok: false });
  });

  it('returns an expired claim so the redeem path can spend it', async () => {
    const expired = { ...claim('old'), mintedAt: NOW - CLAIM_CLIENT_TTL_MS - 1 };
    const secure = fakeSecure();
    secure.data.set(PENDING_MERGE_CLAIMS_KEY, serializePendingClaims([expired]));
    const store = createPendingClaimStore({ secure });
    await expect(store.load()).resolves.toEqual({ ok: true, claims: [expired] });
  });
});

describe('save', () => {
  it('writes the serialized list', async () => {
    const secure = fakeSecure();
    const store = createPendingClaimStore({ secure });
    await expect(store.save([claim('a')])).resolves.toBe('durable');
    expect(secure.write).toHaveBeenCalledWith(PENDING_MERGE_CLAIMS_KEY, serializePendingClaims([claim('a')]));
  });

  it('refuses a list too large for one SecureStore value', async () => {
    const secure = fakeSecure();
    const store = createPendingClaimStore({ secure });
    const huge = { ...claim('a'), token: 'x'.repeat(2000) };
    await expect(store.save([huge])).resolves.toBe('not-durable');
    expect(secure.write).not.toHaveBeenCalled();
  });

  it('passes through a non-durable write', async () => {
    const secure = fakeSecure({ write: jest.fn(async () => 'not-durable' as const) });
    const store = createPendingClaimStore({ secure });
    await expect(store.save([])).resolves.toBe('not-durable');
  });
});
