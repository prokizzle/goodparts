import { clearReview, handOffReview, loadEntryDeleteReview, pendingReview } from '../entryDeleteReviewOffer';
import type { ReviewFacts, ReviewItem } from '../entryDeleteReview';

const FACTS: ReviewFacts = {
  parts: [
    {
      id: 'p1',
      name: 'The Planner',
      descriptionSetBy: 'model',
      hasDescription: true,
      descriptionModelWritten: true,
      linkCount: 0,
      hasUserVerdict: false,
      confirmedFromSuggestion: false,
    },
  ],
  persons: [{ id: 'm1', name: 'Rowan', kind: 'person', relationshipSetBy: 'model', nameAliases: [], linkCount: 3 }],
};
const CANDIDATES = { partIds: ['p1'], personIds: ['m1'] };

describe('loadEntryDeleteReview', () => {
  it('reads fresh facts after a confirmed delete and offers what they qualify', async () => {
    const read = jest.fn().mockResolvedValue(FACTS);
    const offer = await loadEntryDeleteReview('deleted', CANDIDATES, read);
    expect(read).toHaveBeenCalledWith(CANDIDATES);
    expect(offer).toEqual({ items: [{ kind: 'part', id: 'p1', name: 'The Planner' }], error: null });
  });

  it.each(['kept', 'refused', 'unknown', 'not_started', 'unavailable'])(
    'reads nothing and offers nothing after a %s result',
    async (kind) => {
      const read = jest.fn();
      expect(await loadEntryDeleteReview(kind, CANDIDATES, read)).toEqual({ items: [], error: null });
      expect(read).not.toHaveBeenCalled();
    },
  );

  it('reads nothing for an entry that named no parts or people', async () => {
    const read = jest.fn();
    expect(await loadEntryDeleteReview('deleted', { partIds: [], personIds: [] }, read)).toEqual({
      items: [],
      error: null,
    });
    expect(read).not.toHaveBeenCalled();
  });

  it('offers nothing when the read fails, and hands back what it threw', async () => {
    const offline = new Error('offline');
    expect(await loadEntryDeleteReview('deleted', CANDIDATES, jest.fn().mockRejectedValue(offline))).toEqual({
      items: [],
      error: offline,
    });
  });
});

describe('the handoff to the review screen', () => {
  const ITEMS: ReviewItem[] = [{ kind: 'person', id: 'm1', name: 'Rowan' }];

  it('holds the rows under a token, as a copy, for the screen that token opens', () => {
    const rows = [...ITEMS];
    const token = handOffReview('u1', rows);
    rows.push({ kind: 'part', id: 'p1', name: 'The Planner' });
    expect(pendingReview(token)).toEqual({ token, uid: 'u1', items: ITEMS });
  });

  it('finds nothing for an older token or none, once a newer review is held', () => {
    const older = handOffReview('u1', ITEMS);
    const newer = handOffReview(null, ITEMS);
    expect(newer).not.toBe(older);
    expect(pendingReview(older)).toBeNull();
    expect(pendingReview(undefined)).toBeNull();
    // An older screen closing leaves the newer review's rows.
    clearReview(older);
    expect(pendingReview(newer)).not.toBeNull();
  });

  it('drops the rows when their screen closes', () => {
    const token = handOffReview('u1', ITEMS);
    clearReview(token);
    expect(pendingReview(token)).toBeNull();
    // Closing again finds nothing to drop.
    clearReview(token);
    expect(pendingReview(token)).toBeNull();
  });
});
