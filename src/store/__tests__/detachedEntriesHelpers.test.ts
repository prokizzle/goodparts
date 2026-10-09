import { withDetachedEntry, withDetachedReflection } from '../detachedEntries';
import type { FSEntry } from '../journalStoreTypes';

// GOO-1047: the pure half of the entries entry detail holds by id, apart from the feed.

const held = { id: 'old', transcript: 'An older take.', status: 'enriched', analysis: { reflection: 'Before.' } } as FSEntry;
const feed = { id: 'new', transcript: 'New.', status: 'enriched' } as FSEntry;

describe('withDetachedEntry', () => {
  it('holds an entry the feed does not have', () => {
    expect(withDetachedEntry({ entries: [feed], detachedEntries: {} }, 'old', held)).toEqual({ old: held });
  });

  it('holds nothing for an entry the feed has, and drops a stale copy of it', () => {
    expect(withDetachedEntry({ entries: [feed], detachedEntries: { new: feed } }, 'new', feed)).toEqual({});
  });

  it('drops the entry when the server returned nothing, keeping the others', () => {
    expect(withDetachedEntry({ entries: [], detachedEntries: { old: held, other: feed } }, 'old', null)).toEqual({ other: feed });
  });
});

describe('withDetachedReflection', () => {
  it('sets a late reflection on a held entry', () => {
    expect(withDetachedReflection({ old: held }, 'old', 'After.')?.old.analysis?.reflection).toBe('After.');
  });

  it('is null when no entry is held under the id', () => {
    expect(withDetachedReflection({}, 'old', 'After.')).toBeNull();
  });

  it('is null when the held entry already has that reflection', () => {
    expect(withDetachedReflection({ old: held }, 'old', 'Before.')).toBeNull();
  });
});
