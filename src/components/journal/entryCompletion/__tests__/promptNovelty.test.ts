import {
  initialSeenKeys,
  markSeen,
  mergeLine,
  newChipIds,
  newPromptsSince,
  promptContentKey,
  type NoveltyPrompt,
} from '../promptNovelty';

const p = (id: string, over: Partial<NoveltyPrompt> = {}): NoveltyPrompt => ({
  id,
  type: 'gap_fill',
  text: `Question ${id}`,
  targetKind: null,
  targetId: null,
  targetId2: null,
  ...over,
});

describe('promptContentKey', () => {
  it('keys a prompt by what it asks, not by its row id', () => {
    // suggest-prompts deletes and re-inserts every open prompt, so the id changes when nothing else does.
    expect(promptContentKey(p('a'))).toBe(promptContentKey({ ...p('b'), text: 'Question a' }));
  });

  it('ignores case and spacing in the text', () => {
    expect(promptContentKey(p('a', { text: '  What did   Teddy say? ' })))
      .toBe(promptContentKey(p('b', { text: 'what did teddy say?' })));
  });

  it('tolerates a prompt with no text, keying it as empty (goodparts-e6v)', () => {
    // Home must not crash on a row the vault returned without a text; the key still holds the rest.
    expect(promptContentKey(p('a', { text: null }))).toBe(promptContentKey(p('b', { text: '' })));
    expect(promptContentKey(p('a', { text: null }))).not.toBe(promptContentKey(p('a', { text: null, type: 'enrich' })));
  });

  it('tells apart the same text about different targets or types', () => {
    const base = p('a', { targetKind: 'part', targetId: 'p1' });
    expect(promptContentKey(base)).not.toBe(promptContentKey({ ...base, targetId: 'p2' }));
    expect(promptContentKey(base)).not.toBe(promptContentKey({ ...base, type: 'enrich' }));
    expect(promptContentKey(base)).not.toBe(promptContentKey({ ...base, targetId2: 'p3' }));
  });
});

describe('newPromptsSince', () => {
  it('does not count a prompt re-inserted under a new id with the same question', () => {
    const baseline = [promptContentKey(p('old'))];
    expect(newPromptsSince(baseline, [{ ...p('new'), text: 'Question old' }])).toEqual({
      answerableCount: 0,
      mergeCandidates: [],
    });
  });

  it('counts only the record-answerable types, and makes merge prompts their own lines', () => {
    const prompts = [
      p('a'),
      p('b', { type: 'enrich' }),
      p('c', { type: 'reflect' }),
      p('d', { type: 'rename' }),
      p('e', { type: 'disambiguate', targetKind: 'person', targetId: 'm1', targetId2: 'm2' }),
    ];
    expect(newPromptsSince([], prompts)).toEqual({
      answerableCount: 3,
      mergeCandidates: [{ kind: 'person', aId: 'm1', bId: 'm2' }],
    });
  });
});

describe('mergeLine', () => {
  const names = {
    parts: [{ id: 'p1', name: 'Critic' }, { id: 'p2', name: 'Judge' }],
    people: [{ id: 'm1', name: 'Teddy' }, { id: 'm2', name: 'Theodore' }],
  };

  it('names both people when it knows them', () => {
    expect(mergeLine({ kind: 'person', aId: 'm1', bId: 'm2' }, names)).toBe('Possible match: Teddy and Theodore');
  });

  it('names both parts when it knows them', () => {
    expect(mergeLine({ kind: 'part', aId: 'p1', bId: 'p2' }, names)).toBe('Possible match: Critic and Judge');
  });

  it('falls back to a nameless line when either name is unknown', () => {
    expect(mergeLine({ kind: 'person', aId: 'm1', bId: 'm9' }, names)).toBe('Two people might be the same');
    expect(mergeLine({ kind: 'part', aId: null, bId: 'p2' }, names)).toBe('Two parts might be the same');
  });
});

describe('the New chip', () => {
  const prompts = [p('a'), p('b')];

  it('seeds every prompt on screen as seen, so the first view marks nothing', () => {
    const seen = initialSeenKeys(prompts);
    expect(newChipIds(seen, prompts).size).toBe(0);
  });

  it('marks a prompt that arrived after the last view, by its current server id', () => {
    const seen = initialSeenKeys(prompts);
    const next = [{ ...p('a2'), text: 'Question a' }, p('c'), p('b')];
    expect([...newChipIds(seen, next)]).toEqual(['c']);
  });

  it('marks nothing before it has seeded', () => {
    expect(newChipIds(null, prompts).size).toBe(0);
  });

  it('stops marking a prompt once it has been seen, without changing the order it came in', () => {
    const seen = initialSeenKeys([p('a')]);
    const next = [p('c'), p('a')];
    const after = markSeen(seen, next);
    expect(newChipIds(after, next).size).toBe(0);
    expect(after).not.toBe(seen);
    expect(next.map((x) => x.id)).toEqual(['c', 'a']);
  });
});
