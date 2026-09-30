import { MAX_ADDRESSEE_NAME_CHARS } from '../../../services/unsentLetterAddressee';
import {
  EMPTY_LETTER_DRAFT,
  LETTER_MIN_WORDS,
  canContinue,
  draftAddressee,
  draftFromParams,
  isLetterKind,
  isPartKind,
  isSelfKind,
  letterStart,
  letterWordCount,
  meetsMinimumWords,
  singleParam,
  withKind,
  withMode,
  withPart,
  withPerson,
  withPersonName,
  withText,
  type LetterDraft,
} from '../letterDraft';

// GOO-787: an unsent letter being composed. Every addressee goes through the GOO-782 validator.

const draft = (patch: Partial<LetterDraft>): LetterDraft => ({ ...EMPTY_LETTER_DRAFT, ...patch });

describe('the empty draft', () => {
  it('names no one and has no words', () => {
    expect(EMPTY_LETTER_DRAFT).toEqual({ kind: null, partId: null, personId: null, personName: '', mode: 'write', text: '' });
    expect(Object.isFrozen(EMPTY_LETTER_DRAFT)).toBe(true);
    expect(draftAddressee(EMPTY_LETTER_DRAFT)).toBeNull();
    expect(canContinue(EMPTY_LETTER_DRAFT)).toBe(false);
  });
});

describe('kinds', () => {
  it('knows the five kinds and nothing else', () => {
    expect(['to_part', 'from_part', 'to_person', 'to_self_past', 'to_self_future'].every(isLetterKind)).toBe(true);
    expect(isLetterKind('to_everyone')).toBe(false);
    expect(isLetterKind(null)).toBe(false);
  });

  it('tells part and self kinds apart', () => {
    expect(isPartKind('to_part')).toBe(true);
    expect(isPartKind('from_part')).toBe(true);
    expect(isPartKind('to_person')).toBe(false);
    expect(isPartKind(null)).toBe(false);
    expect(isSelfKind('to_self_past')).toBe(true);
    expect(isSelfKind('to_self_future')).toBe(true);
    expect(isSelfKind('to_part')).toBe(false);
    expect(isSelfKind(null)).toBe(false);
  });
});

describe('withKind', () => {
  it('returns the same draft for the same kind', () => {
    const d = draft({ kind: 'to_part', partId: 'p1' });
    expect(withKind(d, 'to_part')).toBe(d);
  });

  it('keeps the part between the two part kinds', () => {
    expect(withKind(draft({ kind: 'to_part', partId: 'p1' }), 'from_part')).toMatchObject({ kind: 'from_part', partId: 'p1' });
  });

  it('drops what the new kind cannot use', () => {
    expect(withKind(draft({ kind: 'to_part', partId: 'p1' }), 'to_person')).toMatchObject({ partId: null, personId: null, personName: '' });
    expect(withKind(draft({ kind: 'to_person', personId: 'm1' }), 'to_self_past')).toMatchObject({ personId: null, personName: '' });
    expect(withKind(draft({ kind: 'to_person', personName: 'Sam' }), 'to_part')).toMatchObject({ personName: '' });
  });

  it('keeps a person when the kind is already a person', () => {
    const d = { ...draft({ kind: 'to_part' }), personName: 'Sam' };
    expect(withKind(d, 'to_person').personName).toBe('Sam');
  });

  it('never mutates the draft it is given', () => {
    const d = Object.freeze(draft({ kind: 'to_part', partId: 'p1', text: 'words' }));
    const next = withKind(d, 'to_person');
    expect(next).not.toBe(d);
    expect(d).toEqual(draft({ kind: 'to_part', partId: 'p1', text: 'words' }));
  });
});

describe('the person: a roster choice XOR a typed name', () => {
  it('replaces a typed name with a roster choice, and a roster choice with a typed name', () => {
    const chosen = withPerson(draft({ kind: 'to_person', personName: 'Sam' }), 'm1');
    expect(chosen).toMatchObject({ personId: 'm1', personName: '' });
    expect(withPersonName(chosen, 'Rose')).toMatchObject({ personId: null, personName: 'Rose' });
  });
});

describe('draftAddressee', () => {
  it('builds each kind', () => {
    expect(draftAddressee(draft({ kind: 'to_part', partId: 'p1' }))).toEqual({ kind: 'to_part', partId: 'p1' });
    expect(draftAddressee(draft({ kind: 'from_part', partId: 'p1' }))).toEqual({ kind: 'from_part', partId: 'p1' });
    expect(draftAddressee(draft({ kind: 'to_person', personId: 'm1' }))).toEqual({ kind: 'to_person', personId: 'm1' });
    expect(draftAddressee(draft({ kind: 'to_person', personName: '  Sam  ' }))).toEqual({ kind: 'to_person', personName: 'Sam' });
    expect(draftAddressee(draft({ kind: 'to_self_past' }))).toEqual({ kind: 'to_self_past' });
    expect(draftAddressee(draft({ kind: 'to_self_future' }))).toEqual({ kind: 'to_self_future' });
  });

  it('names no one until a part or a person is chosen', () => {
    expect(draftAddressee(draft({ kind: 'to_part' }))).toBeNull();
    expect(draftAddressee(draft({ kind: 'to_person' }))).toBeNull();
    expect(canContinue(draft({ kind: 'to_person' }))).toBe(false);
  });

  it('refuses a blank typed name', () => {
    expect(draftAddressee(draft({ kind: 'to_person', personName: '   ' }))).toBeNull();
  });

  it('caps a typed name at the server’s bound, counted after trimming', () => {
    const atCap = 'a'.repeat(MAX_ADDRESSEE_NAME_CHARS);
    expect(canContinue(draft({ kind: 'to_person', personName: ` ${atCap} ` }))).toBe(true);
    expect(canContinue(draft({ kind: 'to_person', personName: `${atCap}a` }))).toBe(false);
  });

  it('holds the Self backstop for a part id', () => {
    expect(draftAddressee(draft({ kind: 'to_part', partId: 'self' }))).toBeNull();
  });
});

describe('words', () => {
  it('counts runs of non-whitespace, as the server does', () => {
    expect(letterWordCount('')).toBe(0);
    expect(letterWordCount('   ')).toBe(0);
    expect(letterWordCount(' one\ttwo\nthree  ')).toBe(3);
  });

  it('asks for the server’s minimum', () => {
    expect(LETTER_MIN_WORDS).toBe(5);
    expect(meetsMinimumWords('one two three four')).toBe(false);
    expect(meetsMinimumWords('one two three four five')).toBe(true);
  });
});

describe('mode and text', () => {
  it('sets each without touching the addressee', () => {
    const d = draft({ kind: 'to_part', partId: 'p1' });
    expect(withMode(d, 'record')).toMatchObject({ mode: 'record', partId: 'p1' });
    expect(withText(d, 'Dear you')).toMatchObject({ text: 'Dear you', partId: 'p1' });
    expect(withPart(d, 'p2').partId).toBe('p2');
  });
});

describe('letterStart', () => {
  it('keys the typed save and the recorded take on the moment the letter opened', () => {
    expect(letterStart(1700000000000)).toEqual({ clientKey: 'letter:1700000000000', promptKey: 'letter:1700000000000' });
  });
});

describe('draftFromParams', () => {
  it('opens a part letter on its part, and a person letter on its person', () => {
    expect(draftFromParams({ kind: 'to_part', partId: 'p1' })).toMatchObject({ kind: 'to_part', partId: 'p1' });
    expect(draftFromParams({ kind: 'from_part', partId: 'p1' })).toMatchObject({ kind: 'from_part', partId: 'p1' });
    expect(draftFromParams({ kind: 'to_person', personId: 'm1' })).toMatchObject({ kind: 'to_person', personId: 'm1' });
  });

  it('ignores what the kind cannot use, and an unknown or missing kind', () => {
    expect(draftFromParams({ kind: 'to_person', partId: 'p1' })).toMatchObject({ kind: 'to_person', partId: null, personId: null });
    expect(draftFromParams({ kind: 'to_part' })).toMatchObject({ kind: 'to_part', partId: null });
    expect(draftFromParams({ kind: 'to_everyone', partId: 'p1' })).toBe(EMPTY_LETTER_DRAFT);
    expect(draftFromParams({})).toBe(EMPTY_LETTER_DRAFT);
    expect(draftFromParams({ kind: ['to_part', 'to_person'] })).toBe(EMPTY_LETTER_DRAFT);
  });
});

describe('singleParam', () => {
  it('reads one non-empty value only', () => {
    expect(singleParam('p1')).toBe('p1');
    expect(singleParam('')).toBeNull();
    expect(singleParam(undefined)).toBeNull();
    expect(singleParam(['a', 'b'])).toBeNull();
  });
});
