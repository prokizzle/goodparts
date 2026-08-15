import { entryRefLabel, plainEntryRefs, splitEntryRefs } from '../insightRefs';

// GOO-455: the worker rewrites "(entry 3)" prompt-ordinals into id tokens at
// generation time; these selectors are the client half — split for tappable
// rendering, flatten for cards and share text, label from evidence.

const ID_A = '11111111-2222-3333-4444-555555555555';
const ID_B = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

describe('splitEntryRefs', () => {
  it('splits text around tokens preserving order', () => {
    expect(splitEntryRefs(`felt close [entry:${ID_A}], then crashed [entry:${ID_B}].`)).toEqual([
      { kind: 'text', text: 'felt close ' },
      { kind: 'entry', id: ID_A },
      { kind: 'text', text: ', then crashed ' },
      { kind: 'entry', id: ID_B },
      { kind: 'text', text: '.' },
    ]);
  });

  it('legacy prose without tokens is a single text segment — raw "(entry 3)" stays prose', () => {
    expect(splitEntryRefs('agreeing leads to a crash (entry 9).')).toEqual([
      { kind: 'text', text: 'agreeing leads to a crash (entry 9).' },
    ]);
  });

  it('a token at position zero emits no leading empty text segment', () => {
    expect(splitEntryRefs(`[entry:${ID_A}] started it.`)).toEqual([
      { kind: 'entry', id: ID_A },
      { kind: 'text', text: ' started it.' },
    ]);
  });

  it('a malformed token (non-uuid) is not parsed', () => {
    expect(splitEntryRefs('[entry:nope]')).toEqual([{ kind: 'text', text: '[entry:nope]' }]);
  });

  it('empty text yields one empty text segment (render-safe)', () => {
    expect(splitEntryRefs('')).toEqual([{ kind: 'text', text: '' }]);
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
  it('flattens tokens to labels for cards and share text', () => {
    expect(
      plainEntryRefs(`crashed [entry:${ID_A}].`, [{ id: ID_A, title: 'Sunday scaries' }]),
    ).toBe('crashed Sunday scaries.');
  });
});
