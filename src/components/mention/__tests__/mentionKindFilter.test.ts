import { filterMentionsByKind, mentionKindChips, resolveKindFilter } from '../mentionKindFilter';

describe('mentionKindChips (GOO-458)', () => {
  it('hides the rail entirely when everything is one kind', () => {
    expect(mentionKindChips([{ type: 'person' }, { type: 'person' }])).toEqual([]);
    expect(mentionKindChips([])).toEqual([]);
  });

  it('shows All plus only the kinds that exist, with counts', () => {
    const chips = mentionKindChips([
      { type: 'person' },
      { type: 'person' },
      { type: 'pet' },
    ]);
    expect(chips).toEqual([
      { key: 'all', label: 'All', count: 3 },
      { key: 'person', label: 'People', count: 2 },
      { key: 'pet', label: 'Pets', count: 1 },
    ]);
  });

  it('keeps kind order stable regardless of mention order', () => {
    const chips = mentionKindChips([{ type: 'place' }, { type: 'person' }]);
    expect(chips.map((c) => c.key)).toEqual(['all', 'person', 'place']);
  });
});

describe('filterMentionsByKind', () => {
  const rows = [{ type: 'person' as const }, { type: 'pet' as const }];

  it('all returns a copy of everything', () => {
    const out = filterMentionsByKind(rows, 'all');
    expect(out).toEqual(rows);
    expect(out).not.toBe(rows);
  });

  it('a kind returns only that kind', () => {
    expect(filterMentionsByKind(rows, 'pet')).toEqual([{ type: 'pet' }]);
  });
});

describe('normalization (Firestore path tolerance)', () => {
  it('counts and filters variant-cased types', () => {
    const rows = [{ type: 'PLACE' as never }, { type: ' pet ' as never }, { type: 'person' as const }];
    const chips = mentionKindChips(rows);
    expect(chips.find((c) => c.key === 'place')?.count).toBe(1);
    expect(chips.find((c) => c.key === 'pet')?.count).toBe(1);
    expect(filterMentionsByKind(rows, 'place')).toEqual([{ type: 'PLACE' }]);
  });
});

describe('resolveKindFilter', () => {
  const chips = mentionKindChips([{ type: 'person' }, { type: 'pet' }]);

  it('keeps a remembered filter whose chip still exists', () => {
    expect(resolveKindFilter(chips, 'pet')).toBe('pet');
  });

  it('falls back to all when the remembered kind vanished', () => {
    expect(resolveKindFilter(chips, 'place')).toBe('all');
    expect(resolveKindFilter([], 'pet')).toBe('all');
  });
});

describe('scenario folds into situation', () => {
  it('one chip with the combined count; the filter matches both raw values', () => {
    const rows = [
      { type: 'situation' as const },
      { type: 'scenario' as const },
      { type: 'person' as const },
    ];
    const chips = mentionKindChips(rows);
    expect(chips.filter((c) => c.label === 'Situations')).toHaveLength(1);
    expect(chips.find((c) => c.key === 'situation')?.count).toBe(2);
    expect(filterMentionsByKind(rows, 'situation')).toHaveLength(2);
  });
});
