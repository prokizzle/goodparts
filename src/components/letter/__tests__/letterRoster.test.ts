import { EMPTY_LETTER_DRAFT, type LetterDraft } from '../letterDraft';
import {
  draftAddresseeName,
  letterPartOptions,
  letterPersonOptions,
  letterRoster,
  letterVisitPart,
  linkedFromParams,
  rosterAddressee,
} from '../letterRoster';

// GOO-787: who a letter can be to, from the user's own roster only.

const PARTS = [
  { id: 'p2', name: 'The Planner', roleCategory: 'manager' },
  { id: 'p1', name: 'The Critic', roleCategory: 'unknown' },
  { id: 'p3', name: 'Self', roleCategory: 'manager' },
  { id: 'p4', name: '  ', roleCategory: 'manager' },
  { id: 'p5', name: 'The Little One', roleCategory: 'exile' },
];
const MENTIONS = [
  { id: 'm2', name: 'Maya', type: 'person' },
  { id: 'm1', name: 'Arlo', type: 'person' },
  { id: 'm3', name: 'Biscuit', type: 'pet' },
  { id: 'm4', name: 'Work', type: 'place' },
  { id: 'm5', name: '', type: 'person' },
];
const ROSTER = letterRoster(PARTS, MENTIONS);
const draft = (patch: Partial<LetterDraft>): LetterDraft => ({ ...EMPTY_LETTER_DRAFT, ...patch });

describe('letterPartOptions', () => {
  it('offers named parts by name, and never a part named Self', () => {
    expect(letterPartOptions(PARTS)).toEqual([
      { id: 'p1', name: 'The Critic' },
      { id: 'p2', name: 'The Planner' },
    ]);
  });

  it('never offers an exile: the picker reads no go-deeper consent', () => {
    expect(letterPartOptions(PARTS).map((p) => p.id)).not.toContain('p5');
    expect(letterPartOptions([{ id: 'x', name: 'Hurt', roleCategory: 'EXILE' }])).toEqual([]);
  });
});

describe('letterPersonOptions', () => {
  it('offers named people only, by name', () => {
    expect(letterPersonOptions(MENTIONS)).toEqual([
      { id: 'm1', name: 'Arlo' },
      { id: 'm2', name: 'Maya' },
    ]);
  });
});

describe('letterRoster with a linked part or person', () => {
  it('adds the part a detail screen linked to when the store does not hold it', () => {
    const roster = letterRoster(PARTS, MENTIONS, { part: { id: 'p9', name: 'The Dreamer' } });
    expect(roster.parts.map((p) => p.id)).toEqual(['p1', 'p9', 'p2']);
  });

  it('keeps the store’s own entry when it already holds the link', () => {
    const roster = letterRoster(PARTS, MENTIONS, { part: { id: 'p1', name: 'Old name' }, person: { id: 'm2', name: 'Old' } });
    expect(roster).toEqual(ROSTER);
  });

  it('adds a linked person, but never a linked part named Self or a blank name', () => {
    const roster = letterRoster(PARTS, MENTIONS, {
      part: { id: 'p8', name: 'Myself' },
      person: { id: 'm9', name: 'Zoe' },
    });
    expect(roster.parts.map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(roster.people.map((p) => p.id)).toEqual(['m1', 'm2', 'm9']);
    expect(letterRoster(PARTS, MENTIONS, { person: { id: 'm8', name: ' ' } }).people).toHaveLength(2);
  });
});

describe('letterRoster with a linked exile', () => {
  it('offers an exile only when its part detail linked to it, the one door', () => {
    expect(ROSTER.parts.map((p) => p.id)).toEqual(['p1', 'p2']);
    const roster = letterRoster(PARTS, MENTIONS, { part: { id: 'p5', name: 'The Little One' } });
    expect(roster.parts.map((p) => p.id)).toEqual(['p1', 'p5', 'p2']);
    expect(rosterAddressee(draft({ kind: 'from_part', partId: 'p5' }), roster)).toEqual({ kind: 'from_part', partId: 'p5' });
    expect(rosterAddressee(draft({ kind: 'from_part', partId: 'p5' }), ROSTER)).toBeNull();
  });
});

describe('linkedFromParams', () => {
  it('reads a linked id with the name it carried', () => {
    expect(linkedFromParams({ partId: 'p9', partName: 'The Dreamer', personId: 'm9', personName: 'Zoe' })).toEqual({
      part: { id: 'p9', name: 'The Dreamer' },
      person: { id: 'm9', name: 'Zoe' },
    });
  });

  it('links nothing without both an id and a name', () => {
    expect(linkedFromParams({ partId: 'p9' })).toEqual({ part: null, person: null });
    expect(linkedFromParams({ personName: 'Zoe' })).toEqual({ part: null, person: null });
  });
});

describe('rosterAddressee', () => {
  it('takes a part or person still on the roster', () => {
    expect(rosterAddressee(draft({ kind: 'to_part', partId: 'p1' }), ROSTER)).toEqual({ kind: 'to_part', partId: 'p1' });
    expect(rosterAddressee(draft({ kind: 'to_person', personId: 'm2' }), ROSTER)).toEqual({ kind: 'to_person', personId: 'm2' });
  });

  it('names no one once the chosen id has left the roster, or was never on it', () => {
    expect(rosterAddressee(draft({ kind: 'from_part', partId: 'gone' }), ROSTER)).toBeNull();
    expect(rosterAddressee(draft({ kind: 'to_part', partId: 'p3' }), ROSTER)).toBeNull();
    expect(rosterAddressee(draft({ kind: 'to_person', personId: 'm3' }), ROSTER)).toBeNull();
  });

  it('needs no roster for a typed name or a letter to oneself', () => {
    expect(rosterAddressee(draft({ kind: 'to_person', personName: 'Sam' }), ROSTER)).toEqual({ kind: 'to_person', personName: 'Sam' });
    expect(rosterAddressee(draft({ kind: 'to_self_future' }), ROSTER)).toEqual({ kind: 'to_self_future' });
  });

  it('names no one for an invalid draft', () => {
    expect(rosterAddressee(EMPTY_LETTER_DRAFT, ROSTER)).toBeNull();
  });
});

describe('draftAddresseeName', () => {
  it('reads the chosen part or person, or the typed name', () => {
    expect(draftAddresseeName(draft({ kind: 'to_part', partId: 'p1' }), ROSTER)).toBe('The Critic');
    expect(draftAddresseeName(draft({ kind: 'to_person', personId: 'm2' }), ROSTER)).toBe('Maya');
    expect(draftAddresseeName(draft({ kind: 'to_person', personName: '  Sam ' }), ROSTER)).toBe('Sam');
  });

  it('has no name for a self kind, no choice, or an id off the roster', () => {
    expect(draftAddresseeName(draft({ kind: 'to_self_past' }), ROSTER)).toBeNull();
    expect(draftAddresseeName(EMPTY_LETTER_DRAFT, ROSTER)).toBeNull();
    expect(draftAddresseeName(draft({ kind: 'to_person', personName: ' ' }), ROSTER)).toBeNull();
    expect(draftAddresseeName(draft({ kind: 'to_part', partId: 'gone' }), ROSTER)).toBeNull();
    expect(draftAddresseeName(draft({ kind: 'to_person', personId: 'gone' }), ROSTER)).toBeNull();
  });
});

describe('letterVisitPart', () => {
  const stored = [{ id: 'p1', name: 'The Critic', roleCategory: 'manager' }];

  it('offers a Visit with the part a part letter named, while the store holds it', () => {
    expect(letterVisitPart(draft({ kind: 'to_part', partId: 'p1' }), stored)).toBe(stored[0]);
    expect(letterVisitPart(draft({ kind: 'from_part', partId: 'p1' }), stored)).toBe(stored[0]);
  });

  it('offers none for a part the store does not hold, or any other kind', () => {
    expect(letterVisitPart(draft({ kind: 'to_part', partId: 'p9' }), stored)).toBeNull();
    expect(letterVisitPart(draft({ kind: 'to_person', personId: 'm1' }), stored)).toBeNull();
    expect(letterVisitPart(draft({ kind: 'to_self_past' }), stored)).toBeNull();
  });
});
