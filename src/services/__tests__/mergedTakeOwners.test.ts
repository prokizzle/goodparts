import {
  MAX_MERGED_TAKE_OWNERS,
  MERGED_TAKE_OWNERS_KEY,
  mergedTakeOwnerFor,
  ownerAfterMerge,
  parseMergedTakeOwners,
  serializeMergedTakeOwners,
  unionMergedTakeOwners,
  withMergedTakeOwner,
  withSentDestination,
  type ClaimMint,
  type MergeProofInput,
  type MergedTakeOwner,
} from '../mergedTakeOwners';
import type { PendingClaimOutcome } from '../mergeClaimOutcome';

const aToB: MergedTakeOwner = { from: 'anon-a', to: 'perm-b' };

/** `count` unrelated pairs, newest first, the order the list is kept in. */
function pairs(count: number, prefix = 'anon'): MergedTakeOwner[] {
  return Array.from({ length: count }, (_, i) => ({ from: `${prefix}-${i}`, to: `perm-${i}` }));
}

describe('storage keys', () => {
  it('keeps the keys older bundles ignore, so renaming one is a deliberate change', () => {
    expect(MERGED_TAKE_OWNERS_KEY).toBe('goodparts.transcriptionQueue.mergedOwners.v1');
    expect(MAX_MERGED_TAKE_OWNERS).toBe(16);
  });
});

describe('parseMergedTakeOwners', () => {
  it('reads a missing value as an empty list, not as corrupt', () => {
    expect(parseMergedTakeOwners(null)).toStrictEqual({ owners: [], corrupt: false });
  });

  it.each(['{bad', '{"from":"anon-a","to":"perm-b"}', '"anon-a"', 'null', '42'])(
    'reads %s as corrupt',
    (raw) => {
      expect(parseMergedTakeOwners(raw)).toStrictEqual({ owners: [], corrupt: true });
    },
  );

  it('drops entries that do not name two different non-empty uids, and says the list is short', () => {
    const raw = JSON.stringify([
      null,
      5,
      'anon-a',
      { from: 1, to: 'perm-b' },
      { from: 'anon-a', to: null },
      { from: '', to: 'perm-b' },
      { from: 'anon-a', to: '' },
      { from: 'anon-a' },
      { from: 'anon-a', to: 'anon-a' },
      aToB,
    ]);

    expect(parseMergedTakeOwners(raw)).toStrictEqual({ owners: [aToB], corrupt: true });
  });

  // The hole the unreadable-value fix left open: the value parses, the survivors look like the
  // whole list, and a mapping the count needs is simply gone. Nothing in `{from}` says whether its
  // destination was never written or was lost, so the reader cannot rule out the second (GOO-591).
  it('reports a value that lost its only entry, rather than reading it as no merges', () => {
    expect(parseMergedTakeOwners(JSON.stringify([{ from: 'anon-a' }]))).toStrictEqual({
      owners: [],
      corrupt: true,
    });
  });

  it('drops both halves of a chain, so no uid resolves two hops', () => {
    const raw = JSON.stringify([
      { from: 'anon-a', to: 'anon-x' },
      { from: 'anon-x', to: 'perm-c' },
    ]);

    expect(parseMergedTakeOwners(raw)).toStrictEqual({ owners: [], corrupt: true });
  });

  it('drops a chain whose second hop names a permanent account as a source', () => {
    // Keeping that half alone — the one a rule in only one direction keeps — would re-own every
    // take of perm-b, an account nothing in this list proves a merge for, into perm-c.
    const raw = JSON.stringify([aToB, { from: 'perm-b', to: 'perm-c' }]);

    expect(parseMergedTakeOwners(raw)).toStrictEqual({ owners: [], corrupt: true });
  });

  it('keeps the first entry for a source listed twice, and reports the destination it lost', () => {
    const raw = JSON.stringify([aToB, { from: 'anon-a', to: 'perm-c' }]);

    expect(parseMergedTakeOwners(raw)).toStrictEqual({ owners: [aToB], corrupt: true });
  });

  it('keeps only the two uids of each entry, and a field it does not read is not a loss', () => {
    // An older bundle reading what a newer one wrote. The pair still resolves, so the count may
    // answer from it; a shape this one cannot read pair-by-pair belongs under a new storage key.
    const raw = JSON.stringify([{ ...aToB, note: 'extra' }]);

    expect(parseMergedTakeOwners(raw)).toStrictEqual({ owners: [aToB], corrupt: false });
  });

  it('reads a pair listed twice as the one mapping it is, with nothing lost', () => {
    const raw = JSON.stringify([aToB, { ...aToB }]);

    expect(parseMergedTakeOwners(raw)).toStrictEqual({ owners: [aToB], corrupt: false });
  });

  it('caps the list at the newest entries, and cannot vouch for the ones past the cap', () => {
    const stored = pairs(MAX_MERGED_TAKE_OWNERS + 4);

    expect(parseMergedTakeOwners(JSON.stringify(stored))).toStrictEqual({
      owners: stored.slice(0, MAX_MERGED_TAKE_OWNERS),
      corrupt: true,
    });
  });

  it('round-trips a serialized list', () => {
    const list = pairs(3);

    expect(parseMergedTakeOwners(serializeMergedTakeOwners(list))).toStrictEqual({
      owners: list,
      corrupt: false,
    });
  });

  // The one value the writer can produce that its own reader will not take back whole. `capped`
  // evicts nothing while the queue is unreadable, so memory — and then the stored value — can pass
  // the cap. Short and `corrupt` beats short and confident: the count then refuses to answer.
  it('reports a list the writer grew past the cap, rather than reading it short and clean', () => {
    const grown = withMergedTakeOwner(pairs(MAX_MERGED_TAKE_OWNERS), aToB, null);

    expect(grown).toHaveLength(MAX_MERGED_TAKE_OWNERS + 1);
    expect(parseMergedTakeOwners(serializeMergedTakeOwners(grown))).toStrictEqual({
      owners: grown.slice(0, MAX_MERGED_TAKE_OWNERS),
      corrupt: true,
    });
  });
});

describe('serializeMergedTakeOwners', () => {
  it('writes only the two uids of each entry', () => {
    const withExtra = { ...aToB, note: 'extra' };

    expect(JSON.parse(serializeMergedTakeOwners([withExtra]))).toStrictEqual([aToB]);
  });
});

describe('withMergedTakeOwner', () => {
  const cToD: MergedTakeOwner = { from: 'anon-c', to: 'perm-d' };

  it('puts a new pair first, without touching the list it was given', () => {
    const list = [cToD];

    expect(withMergedTakeOwner(list, aToB, new Set())).toStrictEqual([aToB, cToD]);
    expect(list).toStrictEqual([cToD]);
  });

  it.each<MergedTakeOwner>([
    { from: '', to: 'perm-b' },
    { from: 'anon-a', to: '' },
    { from: 'anon-a', to: 'anon-a' },
    { from: 7, to: 'perm-b' } as unknown as MergedTakeOwner,
  ])('ignores the invalid pair %o', (owner) => {
    const list = [cToD];

    expect(withMergedTakeOwner(list, owner, new Set())).toBe(list);
  });

  it('ignores a pair already listed', () => {
    const list = [aToB, cToD];

    expect(withMergedTakeOwner(list, { ...aToB }, new Set())).toBe(list);
  });

  it('keeps the original destination for a source already listed', () => {
    const list = [aToB];

    expect(withMergedTakeOwner(list, { from: 'anon-a', to: 'perm-c' }, new Set())).toBe(list);
  });

  it('refuses a pair that would chain onto a listed one, either way round', () => {
    const intoListedSource = [{ from: 'perm-b', to: 'perm-z' }];
    const outOfListedDestination = [{ from: 'anon-z', to: 'anon-a' }];

    expect(withMergedTakeOwner(intoListedSource, aToB, new Set())).toBe(intoListedSource);
    expect(withMergedTakeOwner(outOfListedDestination, aToB, new Set())).toBe(outOfListedDestination);
  });

  it('evicts the oldest pairs no queued take still references once over the cap', () => {
    const list = pairs(3);

    expect(withMergedTakeOwner(list, aToB, new Set(['anon-2']), 3)).toStrictEqual([
      aToB,
      list[0],
      list[2],
    ]);
  });

  it('never evicts a pair a queued take references, even past the cap', () => {
    const list = pairs(3);

    expect(withMergedTakeOwner(list, aToB, new Set(['anon-0', 'anon-1', 'anon-2']), 3)).toStrictEqual(
      [aToB, ...list],
    );
  });

  it('evicts nothing while the queue is unreadable', () => {
    const list = pairs(3);

    expect(withMergedTakeOwner(list, aToB, null, 3)).toStrictEqual([aToB, ...list]);
  });

  it('never evicts the pair it just added, which a take still being stopped may need', () => {
    expect(withMergedTakeOwner(pairs(1), aToB, new Set(), 1)).toStrictEqual([aToB]);
  });

  it('caps at MAX_MERGED_TAKE_OWNERS by default', () => {
    const list = pairs(MAX_MERGED_TAKE_OWNERS);
    const next = withMergedTakeOwner(list, aToB, new Set());

    expect(next).toHaveLength(MAX_MERGED_TAKE_OWNERS);
    expect(next[0]).toBe(aToB);
    expect(next[next.length - 1]).toBe(list[MAX_MERGED_TAKE_OWNERS - 2]);
  });
});

describe('unionMergedTakeOwners', () => {
  const dToE: MergedTakeOwner = { from: 'anon-d', to: 'perm-e' };

  it('keeps the primary pair for a source both lists name', () => {
    expect(
      unionMergedTakeOwners([aToB], [{ from: 'anon-a', to: 'perm-c' }, dToE], new Set()),
    ).toStrictEqual([aToB, dToE]);
  });

  it('returns the primary list itself when the secondary adds nothing', () => {
    const primary = [aToB];

    expect(unionMergedTakeOwners(primary, [], new Set())).toBe(primary);
    expect(unionMergedTakeOwners(primary, [{ ...aToB }], new Set())).toBe(primary);
    expect(unionMergedTakeOwners(primary, [{ from: 'anon-a', to: 'perm-c' }], null)).toBe(primary);
  });

  it('drops secondary pairs that are invalid or would chain', () => {
    const secondary: MergedTakeOwner[] = [
      { from: 'perm-b', to: 'perm-c' },
      { from: 'anon-z', to: 'anon-a' },
      { from: '', to: 'perm-q' },
      { from: 'anon-q', to: 'anon-q' },
      dToE,
      { from: 'perm-e', to: 'perm-f' },
    ];

    expect(unionMergedTakeOwners([aToB], secondary, new Set())).toStrictEqual([aToB, dToE]);
  });

  it('adds secondary pairs to an empty primary', () => {
    const primary: MergedTakeOwner[] = [];
    const next = unionMergedTakeOwners(primary, [aToB], new Set());

    expect(next).toStrictEqual([aToB]);
    expect(primary).toStrictEqual([]);
  });

  it('caps the same way as withMergedTakeOwner', () => {
    const secondary = pairs(3);

    expect(unionMergedTakeOwners([aToB], secondary, new Set(['anon-2']), 3)).toStrictEqual([
      aToB,
      secondary[0],
      secondary[2],
    ]);
    expect(unionMergedTakeOwners([aToB], secondary, null, 3)).toStrictEqual([aToB, ...secondary]);
  });

  it('caps at MAX_MERGED_TAKE_OWNERS by default', () => {
    expect(unionMergedTakeOwners([aToB], pairs(MAX_MERGED_TAKE_OWNERS), new Set())).toHaveLength(
      MAX_MERGED_TAKE_OWNERS,
    );
  });

  it('does not touch either list', () => {
    const primary = [aToB];
    const secondary = [dToE];
    unionMergedTakeOwners(primary, secondary, new Set());

    expect(primary).toStrictEqual([aToB]);
    expect(secondary).toStrictEqual([dToE]);
  });
});

describe('ownerAfterMerge', () => {
  it('maps a merged source to its destination', () => {
    expect(ownerAfterMerge('anon-a', [aToB])).toBe('perm-b');
  });

  it.each(['other-c', 'perm-b', null, undefined, ''])('leaves %p as it is', (uid) => {
    expect(ownerAfterMerge(uid, [aToB])).toBe(uid);
  });

  it('resolves one hop only', () => {
    // A list withMergedTakeOwner and the parser can never build; the lookup still stops at one hop.
    expect(withMergedTakeOwner([aToB], { from: 'perm-b', to: 'perm-c' }, new Set())).toStrictEqual([
      aToB,
    ]);
    expect(ownerAfterMerge('anon-a', [aToB, { from: 'perm-b', to: 'perm-c' }])).toBe('perm-b');
  });
});

describe('withSentDestination', () => {
  const mint: ClaimMint = { startedAt: 1_000, sourceUid: 'anon-a', sentTo: ['perm-b'] };

  it('adds a destination not yet sent, without touching the mint it was given', () => {
    expect(withSentDestination(mint, 'perm-c')).toStrictEqual({ ...mint, sentTo: ['perm-b', 'perm-c'] });
    expect(mint.sentTo).toStrictEqual(['perm-b']);
  });

  it('returns the same mint for a destination already sent', () => {
    expect(withSentDestination(mint, 'perm-b')).toBe(mint);
  });
});

describe('mergedTakeOwnerFor', () => {
  const consumed: PendingClaimOutcome = { kind: 'spent', reason: 'claim_not_found', consumed: true };

  function mint(sentTo: string[] = [], sourceUid = 'anon-a'): ClaimMint {
    return { startedAt: 1_000, sourceUid, sentTo };
  }

  function proof(overrides: Partial<MergeProofInput>): MergeProofInput {
    return {
      outcome: { kind: 'merged' },
      destinationUid: 'perm-b',
      mintedHere: null,
      originSourceUid: null,
      ...overrides,
    };
  }

  const restamp = { kind: 'restamp', owner: aToB };

  it('re-owns after a merge whose source this process minted', () => {
    expect(mergedTakeOwnerFor(proof({ mintedHere: mint(['perm-b']) }))).toStrictEqual(restamp);
  });

  it('re-owns after a merge whose source the origin record proves', () => {
    expect(mergedTakeOwnerFor(proof({ originSourceUid: 'anon-a' }))).toStrictEqual(restamp);
  });

  it('re-owns after a merge where both sources agree', () => {
    expect(
      mergedTakeOwnerFor(proof({ mintedHere: mint(['perm-b']), originSourceUid: 'anon-a' })),
    ).toStrictEqual(restamp);
  });

  it('takes a merge as its own destination proof, whatever earlier requests named', () => {
    expect(mergedTakeOwnerFor(proof({ mintedHere: mint(['perm-c', 'perm-b']) }))).toStrictEqual(restamp);
  });

  it('refuses when the two sources disagree', () => {
    expect(
      mergedTakeOwnerFor(proof({ mintedHere: mint([], 'anon-a'), originSourceUid: 'anon-x' })),
    ).toStrictEqual({ kind: 'skip', reason: 'source-conflict' });
  });

  it('refuses when no source is known', () => {
    expect(mergedTakeOwnerFor(proof({}))).toStrictEqual({ kind: 'skip', reason: 'no-source' });
  });

  it('re-owns after a consumed claim every request for which named this destination', () => {
    expect(mergedTakeOwnerFor(proof({ outcome: consumed, mintedHere: mint(['perm-b']) }))).toStrictEqual(
      restamp,
    );
    expect(
      mergedTakeOwnerFor(
        proof({ outcome: { ...consumed, repeat: true }, mintedHere: mint(['perm-b']) }),
      ),
    ).toStrictEqual(restamp);
  });

  it('refuses a consumed claim one request for which named another account', () => {
    // The earlier attempt may have committed into perm-c: moving A's takes to perm-b would put one
    // person's audio in another's account.
    expect(
      mergedTakeOwnerFor(proof({ outcome: consumed, mintedHere: mint(['perm-b', 'perm-c']) })),
    ).toStrictEqual({ kind: 'skip', reason: 'destination-unproven' });
    expect(
      mergedTakeOwnerFor(proof({ outcome: consumed, mintedHere: mint(['perm-c']) })),
    ).toStrictEqual({ kind: 'skip', reason: 'destination-unproven' });
  });

  it('refuses a consumed claim with no request recorded', () => {
    expect(mergedTakeOwnerFor(proof({ outcome: consumed, mintedHere: mint([]) }))).toStrictEqual({
      kind: 'skip',
      reason: 'destination-unproven',
    });
  });

  it('refuses a consumed claim this process did not mint, even with the source proven', () => {
    expect(
      mergedTakeOwnerFor(proof({ outcome: consumed, mintedHere: null, originSourceUid: 'anon-a' })),
    ).toStrictEqual({ kind: 'skip', reason: 'destination-unproven' });
  });

  it.each<PendingClaimOutcome>([
    { kind: 'busy' },
    { kind: 'none' },
    { kind: 'held', reason: 'destination' },
    { kind: 'held', reason: 'destination-unknown' },
    { kind: 'held', reason: 'not-permanent' },
    { kind: 'held', reason: 'session-moved' },
    { kind: 'kept', reason: 'aborted' },
    { kind: 'kept', reason: 'session_mismatch' },
    { kind: 'kept', reason: 'session_moved' },
    { kind: 'kept', reason: 'error' },
    { kind: 'spent', reason: 'claim_not_found' },
    { kind: 'spent', reason: 'claim_not_found', repeat: true },
    { kind: 'spent', reason: 'not_anonymous' },
    { kind: 'spent', reason: 'not_anonymous', repeat: true },
    { kind: 'spent', reason: 'cannot_claim_self' },
  ])('moves nothing after %o, which proves no commit', (outcome) => {
    expect(
      mergedTakeOwnerFor(proof({ outcome, mintedHere: mint(['perm-b']), originSourceUid: 'anon-a' })),
    ).toStrictEqual({ kind: 'skip', reason: 'not-proven' });
  });

  it('refuses a source that is the destination', () => {
    expect(mergedTakeOwnerFor(proof({ mintedHere: mint(['perm-b'], 'perm-b') }))).toStrictEqual({
      kind: 'skip',
      reason: 'invalid',
    });
  });

  it('refuses an empty source or destination', () => {
    expect(mergedTakeOwnerFor(proof({ originSourceUid: '' }))).toStrictEqual({
      kind: 'skip',
      reason: 'invalid',
    });
    expect(
      mergedTakeOwnerFor(proof({ originSourceUid: 'anon-a', destinationUid: '' })),
    ).toStrictEqual({ kind: 'skip', reason: 'invalid' });
  });
});
