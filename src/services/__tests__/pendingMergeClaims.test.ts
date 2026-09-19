import { UNBOUND_CLAIM_DESTINATION } from '../anonymousDataGuard';
import { encodeClaimOrigin } from '../mergedTakeOwners';
import {
  CLAIM_CLIENT_TTL_MS,
  LEGACY_CLAIM_KEYS,
  LEGACY_UNKNOWN_DESTINATION,
  MAX_PENDING_CLAIMS,
  PENDING_MERGE_CLAIMS_KEY,
  addPendingClaim,
  bindPendingClaim,
  claimFromLegacyKeys,
  oldestFirst,
  parsePendingClaims,
  pruneExpiredClaims,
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

  it('keeps an entry whose destination is legacy-unknown, since it is a non-empty string', () => {
    const entry = claim('a', { destination: LEGACY_UNKNOWN_DESTINATION });
    const raw = JSON.stringify({ v: 1, claims: [entry] });
    expect(parsePendingClaims(raw)).toEqual([entry]);
  });
});

describe('pruneExpiredClaims', () => {
  it('drops a claim past the client TTL and keeps one at the edge, without mutating', () => {
    const stale = claim('old', { mintedAt: NOW - CLAIM_CLIENT_TTL_MS - 1 });
    const edge = claim('edge', { mintedAt: NOW - CLAIM_CLIENT_TTL_MS });
    const live = claim('live');
    const list = [stale, edge, live];
    expect(pruneExpiredClaims(list, NOW)).toEqual([edge, live]);
    expect(list).toEqual([stale, edge, live]);
  });

  it('keeps every claim when none has expired', () => {
    const list = [claim('a'), claim('b')];
    expect(pruneExpiredClaims(list, NOW)).toEqual(list);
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

  describe('dropping every other claim from a newly proven source (GOO-579)', () => {
    it('drops an unbound same-source entry', () => {
      const stale = claim('old', { sourceUid: 'anon-a' });
      const result = addPendingClaim([stale], claim('new', { sourceUid: 'anon-a' }), NOW);
      expect(result).toEqual({ full: false, list: [claim('new', { sourceUid: 'anon-a' })] });
    });

    it('drops a bound same-source entry too', () => {
      const stale = claim('old', { sourceUid: 'anon-a', destination: 'perm-x' });
      const result = addPendingClaim([stale], claim('new', { sourceUid: 'anon-a' }), NOW);
      expect(result).toEqual({ full: false, list: [claim('new', { sourceUid: 'anon-a' })] });
    });

    it('keeps a null-source (migrated, unproven) entry', () => {
      const migrated = claim('legacy', { sourceUid: null });
      const result = addPendingClaim([migrated], claim('new', { sourceUid: 'anon-a' }), NOW);
      expect(result).toEqual({
        full: false,
        list: [migrated, claim('new', { sourceUid: 'anon-a' })],
      });
    });

    it('keeps entries from other sources', () => {
      const other = claim('other', { sourceUid: 'anon-b' });
      const result = addPendingClaim([other], claim('new', { sourceUid: 'anon-a' }), NOW);
      expect(result).toEqual({
        full: false,
        list: [other, claim('new', { sourceUid: 'anon-a' })],
      });
    });

    it('makes room in a list that was full only because of same-source entries', () => {
      const sameSource = ['a', 'b', 'c', 'd'].map((t) => claim(t, { sourceUid: 'anon-a' }));
      const result = addPendingClaim(sameSource, claim('new', { sourceUid: 'anon-a' }), NOW);
      expect(result).toEqual({ full: false, list: [claim('new', { sourceUid: 'anon-a' })] });
    });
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

  it('does not fall back to the advisory source when the origin names another token', () => {
    const values = { ...base, origin: encodeClaimOrigin('other', 'anon-x') };
    expect(claimFromLegacyKeys(values, NOW)?.sourceUid).toBeNull();
  });

  it('keeps the claim with no source when neither proves one', () => {
    expect(claimFromLegacyKeys({ ...base, origin: null, source: null }, NOW)?.sourceUid).toBeNull();
  });

  it.each([
    ['null', null],
    ['empty', ''],
  ])('treats a %s destination as legacy-unknown, never unbound (GOO-557)', (_label, destination) => {
    expect(claimFromLegacyKeys({ ...base, destination }, NOW)?.destination).toBe(LEGACY_UNKNOWN_DESTINATION);
  });

  it('returns null without a token', () => {
    expect(claimFromLegacyKeys({ ...base, token: null }, NOW)).toBeNull();
    expect(claimFromLegacyKeys({ ...base, token: '' }, NOW)).toBeNull();
  });
});
