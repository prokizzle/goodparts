import { nextCursor, appendPage, computeHasMore } from '../entriesPagination';

describe('nextCursor', () => {
  it('returns the last entry raw createdAtIso verbatim (full-precision cursor)', () => {
    const entries = [
      { id: 'a', createdAtIso: '2026-07-08T10:00:00.500000+00:00' },
      { id: 'b', createdAtIso: '2026-07-07T10:00:00.123456+00:00' },
    ];
    expect(nextCursor(entries)).toBe('2026-07-07T10:00:00.123456+00:00');
  });

  it('returns undefined for an empty list', () => {
    expect(nextCursor([])).toBeUndefined();
  });

  it('returns undefined when the last entry has no cursor', () => {
    expect(nextCursor([{ id: 'a', createdAtIso: '2026-07-08T10:00:00Z' }, { id: 'b' }])).toBeUndefined();
  });
});

describe('appendPage', () => {
  it('appends the new page after the existing entries', () => {
    const existing = [{ id: 'a' }, { id: 'b' }];
    const page = [{ id: 'c' }, { id: 'd' }];
    expect(appendPage(existing, page).map((e) => e.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('drops page items whose id already exists (existing wins)', () => {
    const existing = [{ id: 'a', n: 1 }, { id: 'b', n: 2 }];
    const page = [{ id: 'b', n: 99 }, { id: 'c', n: 3 }];
    const result = appendPage(existing, page);
    expect(result.map((e) => e.id)).toEqual(['a', 'b', 'c']);
    expect(result.find((e) => e.id === 'b')?.n).toBe(2); // existing kept, not overwritten
  });

  it('returns existing unchanged for an empty page', () => {
    expect(appendPage([{ id: 'a' }], []).map((e) => e.id)).toEqual(['a']);
  });
});

describe('computeHasMore', () => {
  it('is true when the page filled the requested size', () => {
    expect(computeHasMore(20, 20)).toBe(true);
  });
  it('is false when the page was short (last page)', () => {
    expect(computeHasMore(7, 20)).toBe(false);
  });
  it('is false for an empty page', () => {
    expect(computeHasMore(0, 20)).toBe(false);
  });
});
