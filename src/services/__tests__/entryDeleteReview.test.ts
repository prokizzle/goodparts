import {
  choicesFor,
  hasReviewCandidates,
  itemCandidates,
  offerableItems,
  refreshedItems,
  reviewCandidates,
  reviewItemKey,
  reviewItems,
  selectedForDelete,
  withChoice,
  type ReviewItem,
  type ReviewPartFacts,
  type ReviewPersonFacts,
} from '../entryDeleteReview';

function part(over: Partial<ReviewPartFacts> = {}): ReviewPartFacts {
  return {
    id: 'p1',
    name: 'The Planner',
    descriptionSetBy: 'model',
    hasDescription: true,
    descriptionModelWritten: true,
    linkCount: 0,
    hasUserVerdict: false,
    confirmedFromSuggestion: false,
    ...over,
  };
}

function person(over: Partial<ReviewPersonFacts> = {}): ReviewPersonFacts {
  return {
    id: 'm1',
    name: 'Rowan',
    kind: 'person',
    relationshipSetBy: 'model',
    nameAliases: [],
    linkCount: 0,
    ...over,
  };
}

describe('reviewCandidates', () => {
  it('takes each part and person id once, and skips people never resolved to a person', () => {
    expect(
      reviewCandidates(
        [{ partId: 'p1' }, { partId: 'p2' }, { partId: 'p1' }],
        [{ personId: 'm1' }, { personId: null }, { personId: 'm1' }],
      ),
    ).toEqual({ partIds: ['p1', 'p2'], personIds: ['m1'] });
  });

  it('is empty for an entry that named nothing', () => {
    const none = reviewCandidates([], [{ personId: null }]);
    expect(none).toEqual({ partIds: [], personIds: [] });
    expect(hasReviewCandidates(none)).toBe(false);
  });

  it('has candidates when either list does', () => {
    expect(hasReviewCandidates({ partIds: ['p1'], personIds: [] })).toBe(true);
    expect(hasReviewCandidates({ partIds: [], personIds: ['m1'] })).toBe(true);
  });
});

describe('reviewItems', () => {
  it('offers a part and a person that no entry links and nobody shaped', () => {
    expect(reviewItems({ parts: [part()], persons: [person()] })).toEqual([
      { kind: 'part', id: 'p1', name: 'The Planner' },
      { kind: 'person', id: 'm1', name: 'Rowan' },
    ]);
  });

  it('offers nothing another entry still links', () => {
    expect(reviewItems({ parts: [part({ linkCount: 1 })], persons: [person({ linkCount: 2 })] })).toEqual([]);
  });

  it.each([
    ['its description was written by the user', part({ descriptionSetBy: 'user' })],
    ['a relationship touching it has a user verdict', part({ hasUserVerdict: true })],
    ['it was confirmed from a suggestion', part({ confirmedFromSuggestion: true })],
    // A migration defaulted description_set_by to 'model' for every part that existed then, the
    // user's descriptions too. Only description_model_written_at proves the model wrote it.
    ['its description is marked model but not proven model-written', part({ descriptionModelWritten: false })],
  ])('keeps a part out when %s', (_label, shaped) => {
    expect(reviewItems({ parts: [shaped], persons: [] })).toEqual([]);
  });

  it('offers a part with no description, whatever its provenance marker says', () => {
    expect(
      reviewItems({ parts: [part({ hasDescription: false, descriptionModelWritten: false })], persons: [] }),
    ).toEqual([{ kind: 'part', id: 'p1', name: 'The Planner' }]);
  });

  it('offers a part whose description has no recorded setter', () => {
    expect(reviewItems({ parts: [part({ descriptionSetBy: null })], persons: [] })).toHaveLength(1);
  });

  it.each([
    ['its relationship was set by the user', person({ relationshipSetBy: 'user' })],
    ['it was renamed', person({ nameAliases: ['Ro'] })],
  ])('keeps a person out when %s', (_label, shaped) => {
    expect(reviewItems({ parts: [], persons: [shaped] })).toEqual([]);
  });

  it.each(['pet', 'place', null])('offers no %s mention: the words say people', (kind) => {
    expect(reviewItems({ parts: [], persons: [person({ kind })] })).toEqual([]);
  });

  it('lists parts before people, each by name regardless of case, then by id', () => {
    const items = reviewItems({
      parts: [part({ id: 'p2', name: 'the worrier' }), part({ id: 'p1', name: 'The Critic' })],
      persons: [person({ id: 'm3', name: 'Sky' }), person({ id: 'm2', name: 'ash' }), person({ id: 'm1', name: 'Ash' })],
    });
    expect(items.map((i) => i.id)).toEqual(['p1', 'p2', 'm1', 'm2', 'm3']);
  });
});

const ITEMS: ReviewItem[] = [
  { kind: 'part', id: 'x', name: 'The Planner' },
  { kind: 'person', id: 'x', name: 'Rowan' },
  { kind: 'person', id: 'm2', name: 'Sky' },
];

describe('choosing', () => {
  it('keys a row by kind as well as id, as parts and people come from different tables', () => {
    expect(reviewItemKey(ITEMS[0])).toBe('part:x');
    expect(reviewItemKey(ITEMS[1])).toBe('person:x');
  });

  it('selects nothing until a row is marked Delete', () => {
    expect(selectedForDelete(ITEMS, new Map())).toEqual([]);
  });

  it('selects the rows marked Delete, in list order, and not those marked Keep', () => {
    let choices = withChoice(new Map(), ITEMS[2], 'delete');
    choices = withChoice(choices, ITEMS[0], 'delete');
    choices = withChoice(choices, ITEMS[1], 'keep');
    expect(selectedForDelete(ITEMS, choices)).toEqual([ITEMS[0], ITEMS[2]]);
  });

  it('returns new choices and leaves the old ones as they were', () => {
    const before = withChoice(new Map(), ITEMS[0], 'delete');
    const after = withChoice(before, ITEMS[0], 'keep');
    expect(before.get('part:x')).toBe('delete');
    expect(after.get('part:x')).toBe('keep');
  });
});

describe('offerableItems', () => {
  const rows: ReviewItem[] = [
    { kind: 'part', id: 'p1', name: 'The Planner' },
    { kind: 'person', id: 'm1', name: 'Rowan' },
  ];

  it('offers every row while delete_person exists', () => {
    expect(offerableItems(rows, false)).toEqual(rows);
  });

  // Without delete_person a person cannot be deleted, so a people-only review would open blank.
  it('drops the people once delete_person is known missing', () => {
    expect(offerableItems(rows, true)).toEqual([rows[0]]);
    expect(offerableItems([rows[1]], true)).toEqual([]);
  });
});

describe('itemCandidates', () => {
  it('splits rows into part and person ids', () => {
    expect(itemCandidates(ITEMS)).toEqual({ partIds: ['x'], personIds: ['x', 'm2'] });
  });
});

describe('after a fresh read', () => {
  it('keeps only the rows the read still offers, with its names', () => {
    const fresh: ReviewItem[] = [
      { kind: 'person', id: 'm2', name: 'Skye' },
      // Not shown before: a fresh read never adds rows.
      { kind: 'part', id: 'p9', name: 'The Sleeper' },
    ];
    expect(refreshedItems(ITEMS, fresh)).toEqual([{ kind: 'person', id: 'm2', name: 'Skye' }]);
  });

  it('drops the choices of rows no longer shown', () => {
    const choices = withChoice(withChoice(new Map(), ITEMS[0], 'delete'), ITEMS[2], 'keep');
    expect([...choicesFor([ITEMS[2]], choices)]).toEqual([['person:m2', 'keep']]);
  });
});
