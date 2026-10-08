import { entryRefLabel, plainEntryRefs, splitCitations } from '../insightRefs';

// GOO-455: the worker rewrites "(entry 3)" prompt-ordinals into id tokens at
// generation time; these selectors are the client half — split for tappable
// rendering, flatten for cards and share text, label from evidence.
// GOO-1010: legacy rows lost the parentheses with the ordinal, so the client
// puts them back on a parenthetical citation — "(Title)", adjacent citations as
// one "(Title A; Title B)" group, and text that already wraps the token in
// parentheses is not doubled. A prose citation ("In [entry:…], you…") is a noun
// in the sentence and stays bare.

const ID_A = '11111111-2222-3333-4444-555555555555';
const ID_B = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const ID_C = 'ffffffff-0000-1111-2222-333333333333';
const ID_UNKNOWN = '99999999-8888-7777-6666-555555555555';
const tok = (id: string) => `[entry:${id}]`;

const EVIDENCE = [
  { id: ID_A, title: 'Sunday scaries' },
  { id: ID_B, title: 'Building a case' },
  { id: ID_C, title: 'Quiet morning' },
];

describe('splitCitations', () => {
  it('splits text around single-token groups, preserving order', () => {
    expect(splitCitations(`felt close ${tok(ID_A)}, then crashed ${tok(ID_B)}.`)).toEqual([
      { kind: 'text', text: 'felt close ' },
      { kind: 'refs', ids: [ID_A], wrap: true },
      { kind: 'text', text: ', then crashed ' },
      { kind: 'refs', ids: [ID_B], wrap: true },
      { kind: 'text', text: '.' },
    ]);
  });

  it('legacy prose without tokens is a single text segment — raw "(entry 3)" stays prose', () => {
    expect(splitCitations('agreeing leads to a crash (entry 9).')).toEqual([
      { kind: 'text', text: 'agreeing leads to a crash (entry 9).' },
    ]);
  });

  it('date-only citations (GOO-1005 shape) are left as written', () => {
    expect(splitCitations('pulling away (2026-10-08).')).toEqual([
      { kind: 'text', text: 'pulling away (2026-10-08).' },
    ]);
  });

  it('a token at position zero emits no leading empty text segment', () => {
    expect(splitCitations(`${tok(ID_A)} started it.`)).toEqual([
      { kind: 'refs', ids: [ID_A], wrap: false },
      { kind: 'text', text: ' started it.' },
    ]);
  });

  it('consumes parentheses that already wrap the token so they are not doubled', () => {
    expect(splitCitations(`pulling away (${tok(ID_A)}).`)).toEqual([
      { kind: 'text', text: 'pulling away ' },
      { kind: 'refs', ids: [ID_A], wrap: true },
      { kind: 'text', text: '.' },
    ]);
    expect(splitCitations(`away ( ${tok(ID_A)} ) now`)).toEqual([
      { kind: 'text', text: 'away ' },
      { kind: 'refs', ids: [ID_A], wrap: true },
      { kind: 'text', text: ' now' },
    ]);
  });

  it('groups tokens separated only by whitespace, commas or semicolons', () => {
    expect(splitCitations(`it recurs ${tok(ID_A)} ${tok(ID_B)}.`)).toEqual([
      { kind: 'text', text: 'it recurs ' },
      { kind: 'refs', ids: [ID_A, ID_B], wrap: true },
      { kind: 'text', text: '.' },
    ]);
    expect(splitCitations(`it recurs ${tok(ID_A)}, ${tok(ID_B)}; ${tok(ID_C)}, then`)).toEqual([
      { kind: 'text', text: 'it recurs ' },
      { kind: 'refs', ids: [ID_A, ID_B, ID_C], wrap: true },
      { kind: 'text', text: ', then' },
    ]);
  });

  it('lists an entry cited twice in one group once', () => {
    expect(splitCitations(`it recurs ${tok(ID_A)}, ${tok(ID_B)}, ${tok(ID_A)}`)).toEqual([
      { kind: 'text', text: 'it recurs ' },
      { kind: 'refs', ids: [ID_A, ID_B], wrap: true },
    ]);
  });

  it('groups tokens already grouped inside one parenthesis', () => {
    expect(splitCitations(`it recurs (${tok(ID_A)}, ${tok(ID_B)}).`)).toEqual([
      { kind: 'text', text: 'it recurs ' },
      { kind: 'refs', ids: [ID_A, ID_B], wrap: true },
      { kind: 'text', text: '.' },
    ]);
  });

  it('inside a wider parenthetical the group is not wrapped again', () => {
    expect(splitCitations(`it recurs (see ${tok(ID_A)} and ${tok(ID_B)}).`)).toEqual([
      { kind: 'text', text: 'it recurs (see ' },
      { kind: 'refs', ids: [ID_A], wrap: false },
      { kind: 'text', text: ' and ' },
      { kind: 'refs', ids: [ID_B], wrap: false },
      { kind: 'text', text: ').' },
    ]);
    expect(splitCitations(`(${tok(ID_A)} first`)).toEqual([
      { kind: 'text', text: '(' },
      { kind: 'refs', ids: [ID_A], wrap: false },
      { kind: 'text', text: ' first' },
    ]);
  });

  it('a closed parenthetical earlier in the text does not suppress wrapping', () => {
    expect(splitCitations(`a (side note) then ${tok(ID_A)}`)).toEqual([
      { kind: 'text', text: 'a (side note) then ' },
      { kind: 'refs', ids: [ID_A], wrap: true },
    ]);
    expect(splitCitations(`stray ) then ${tok(ID_A)}`)).toEqual([
      { kind: 'text', text: 'stray ) then ' },
      { kind: 'refs', ids: [ID_A], wrap: true },
    ]);
  });

  it('a malformed token (non-uuid) is not parsed', () => {
    expect(splitCitations('[entry:nope]')).toEqual([{ kind: 'text', text: '[entry:nope]' }]);
  });

  it('empty text yields one empty text segment (render-safe)', () => {
    expect(splitCitations('')).toEqual([{ kind: 'text', text: '' }]);
  });
});

describe('entryRefLabel', () => {
  it('prefers the entry title', () => {
    expect(entryRefLabel(ID_A, [{ id: ID_A, title: 'A hard morning' }])).toBe('A hard morning');
  });

  it('caps long titles so an inline link cannot swallow the paragraph', () => {
    const long = 'x'.repeat(60);
    expect(entryRefLabel(ID_A, [{ id: ID_A, title: long }])).toBe(`${'x'.repeat(48)}...`);
  });

  it('falls back to the date, then to a neutral phrase — never the id', () => {
    expect(entryRefLabel(ID_A, [{ id: ID_A, createdAt: new Date(2026, 7, 3) }])).toBe('Aug 3');
    expect(entryRefLabel(ID_A, [{ id: ID_A, title: '  ' }])).toBe('an earlier entry');
    expect(entryRefLabel(ID_A, [])).toBe('an earlier entry');
  });
});

describe('plainEntryRefs', () => {
  it('mid-sentence citation becomes a parenthetical title', () => {
    expect(plainEntryRefs(`pulling away ${tok(ID_B)} and then`, EVIDENCE)).toBe(
      'pulling away (Building a case) and then',
    );
  });

  it('end-of-sentence citation keeps the period after the parenthesis', () => {
    expect(plainEntryRefs(`crashed ${tok(ID_A)}.`, EVIDENCE)).toBe('crashed (Sunday scaries).');
  });

  it('already-parenthesized citation is not doubled', () => {
    expect(plainEntryRefs(`crashed (${tok(ID_A)}).`, EVIDENCE)).toBe('crashed (Sunday scaries).');
  });

  it('two and three adjacent citations join into one group', () => {
    expect(plainEntryRefs(`recurs ${tok(ID_A)} ${tok(ID_B)}.`, EVIDENCE)).toBe(
      'recurs (Sunday scaries; Building a case).',
    );
    expect(plainEntryRefs(`recurs (${tok(ID_A)}, ${tok(ID_B)}; ${tok(ID_C)}).`, EVIDENCE)).toBe(
      'recurs (Sunday scaries; Building a case; Quiet morning).',
    );
  });

  it('a citation at the start of a sentence is its subject and stays bare', () => {
    expect(plainEntryRefs(`${tok(ID_A)} started it.`, EVIDENCE)).toBe('Sunday scaries started it.');
    expect(plainEntryRefs(`It recurs. ${tok(ID_A)} showed it first.`, EVIDENCE)).toBe(
      'It recurs. Sunday scaries showed it first.',
    );
    expect(plainEntryRefs(`It recurs!\n${tok(ID_A)} showed it first.`, EVIDENCE)).toBe(
      'It recurs!\nSunday scaries showed it first.',
    );
  });

  // The worker's prose-form output (synthesize-memory.test.ts pins
  // "In [entry:bbbb], you compared conflict styles."): the token is a noun.
  it('a prose-form citation after a preposition stays bare', () => {
    expect(plainEntryRefs(`In ${tok(ID_A)}, you compared conflict styles.`, EVIDENCE)).toBe(
      'In Sunday scaries, you compared conflict styles.',
    );
    expect(plainEntryRefs(`as ${tok(ID_A)} showed`, EVIDENCE)).toBe('as Sunday scaries showed');
    expect(plainEntryRefs(`Back FROM ${tok(ID_A)}.`, EVIDENCE)).toBe('Back FROM Sunday scaries.');
  });

  it('a conjunction continues the previous citation\'s form', () => {
    expect(plainEntryRefs(`like ${tok(ID_A)} and ${tok(ID_B)} showed`, EVIDENCE)).toBe(
      'like Sunday scaries and Building a case showed',
    );
    expect(plainEntryRefs(`crashed ${tok(ID_A)} and ${tok(ID_B)}.`, EVIDENCE)).toBe(
      'crashed (Sunday scaries) and (Building a case).',
    );
    expect(plainEntryRefs(`crashed ${tok(ID_A)}, or ${tok(ID_B)}.`, EVIDENCE)).toBe(
      'crashed (Sunday scaries), or (Building a case).',
    );
  });

  it('a conjunction with no citation before it does not make a noun', () => {
    expect(plainEntryRefs(`rested and ${tok(ID_A)}.`, EVIDENCE)).toBe('rested and (Sunday scaries).');
  });

  it('the worker\'s parenthesized output keeps exactly one pair of parentheses', () => {
    expect(plainEntryRefs(`you felt it again (${tok(ID_A)}).`, EVIDENCE)).toBe(
      'you felt it again (Sunday scaries).',
    );
    expect(plainEntryRefs(`In (${tok(ID_A)}; ${tok(ID_B)}), it recurs.`, EVIDENCE)).toBe(
      'In (Sunday scaries; Building a case), it recurs.',
    );
  });

  it('inside a wider parenthetical the titles are not wrapped again', () => {
    expect(plainEntryRefs(`recurs (see ${tok(ID_A)}).`, EVIDENCE)).toBe('recurs (see Sunday scaries).');
  });

  it('an unknown id keeps the neutral fallback, parenthesized like any other', () => {
    expect(plainEntryRefs(`crashed ${tok(ID_UNKNOWN)}.`, EVIDENCE)).toBe('crashed (an earlier entry).');
  });

  it('legacy "(entry N)" and date-only text are left as written', () => {
    expect(plainEntryRefs('crashed (entry 3).', EVIDENCE)).toBe('crashed (entry 3).');
    expect(plainEntryRefs('crashed (2026-10-08).', EVIDENCE)).toBe('crashed (2026-10-08).');
  });
});
