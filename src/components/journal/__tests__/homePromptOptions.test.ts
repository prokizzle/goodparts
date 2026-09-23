import { selectHomePromptOptions, promptOptionKey, findPromptOption, answersOnce, DEFAULT_DAILY_PROMPT } from '../homePromptOptions';
import type { GeneratedPrompt, PromptOption } from '../promptGenerator';

const server = [
  { id: 's1', type: 'gap_fill', text: 'When the meeting replays at 2am…', targetKind: 'part', targetId: 'p1' },
  { id: 's2', type: 'disambiguate', text: 'Same Sara?', targetKind: null, targetId: null },
];

describe('selectHomePromptOptions', () => {
  it('drops non-recordable types and ends with the daily prompt', () => {
    const out = selectHomePromptOptions({
      serverPrompts: server,
      generated: [{ id: 'part:p9', text: 'What is the Critic…?', source: 'part', subject: { kind: 'part', id: 'p9' } }],
      localDay: 0,
      firstSession: null,
    });
    expect(out.map((o) => o.id)).toEqual(['s1', null]);
    expect(out[1].subject).toEqual({ kind: 'part', id: 'p9' });
  });

  it('falls back to the default text when nothing was generated', () => {
    const out = selectHomePromptOptions({ serverPrompts: [], generated: [], localDay: 3, firstSession: null });
    expect(out).toEqual([{ id: null, text: DEFAULT_DAILY_PROMPT, subject: null }]);
  });

  // The first-session lead outranks priority (GOO-379), and the list keeps everything else in
  // its order behind it (the #548 review).
  describe('with a first-session lead', () => {
    const ranked = [
      { id: 's1', type: 'gap_fill', text: 'When the meeting replays at 2am…', targetKind: 'part', targetId: 'p1' },
      { id: 's2', type: 'disambiguate', text: 'Same Sara?', targetKind: null, targetId: null },
      { id: 's3', type: 'reflect', text: 'What stayed with you today?', targetKind: null, targetId: null },
      { id: 's4', type: 'enrich', text: 'What is Sam like when things go well?', targetKind: 'person', targetId: 'm1' },
    ];
    const select = (firstSession: PromptOption) =>
      selectHomePromptOptions({ serverPrompts: ranked, generated: [], localDay: 0, firstSession });

    it('puts a lead about the entry first, then the server prompts in order, then the daily prompt', () => {
      const lead: PromptOption = { id: null, text: 'What more is there to “A long day”?', subject: { kind: 'entry', id: 'e1' } };

      expect(select(lead)).toEqual([
        lead,
        { id: 's1', text: ranked[0].text, subject: { kind: 'part', id: 'p1' } },
        { id: 's3', text: ranked[2].text, subject: null },
        { id: 's4', text: ranked[3].text, subject: { kind: 'mention', id: 'm1' } },
        { id: null, text: DEFAULT_DAILY_PROMPT, subject: null },
      ]);
    });

    it('moves a server prompt that leads to the front, without listing it twice', () => {
      const lead: PromptOption = { id: 's4', text: ranked[3].text, subject: { kind: 'mention', id: 'm1' } };

      expect(select(lead).map((o) => o.id)).toEqual(['s4', 's1', 's3', null]);
    });
  });
});

describe('promptOptionKey', () => {
  it('uses the server id, else the subject, else daily', () => {
    expect(promptOptionKey({ id: 's1', text: 'x', subject: null })).toBe('s1');
    expect(promptOptionKey({ id: null, text: 'x', subject: { kind: 'entry', id: 'e1' } })).toBe('entry:e1');
    expect(promptOptionKey({ id: null, text: 'x', subject: null })).toBe('daily');
  });
});

describe('answersOnce', () => {
  it('holds for a server prompt and the first-session lead about the entry', () => {
    expect(answersOnce({ id: 's1', text: 'x', subject: null })).toBe(true);
    expect(answersOnce({ id: 's1', text: 'x', subject: { kind: 'part', id: 'p1' } })).toBe(true);
    expect(answersOnce({ id: null, text: 'x', subject: { kind: 'entry', id: 'e1' } })).toBe(true);
  });

  it('does not hold for a daily slot home keeps offering', () => {
    expect(answersOnce({ id: null, text: 'x', subject: null })).toBe(false);
    expect(answersOnce({ id: null, text: 'x', subject: { kind: 'part', id: 'p1' } })).toBe(false);
    expect(answersOnce({ id: null, text: 'x', subject: { kind: 'mention', id: 'm1' } })).toBe(false);
  });
});

describe('findPromptOption', () => {
  it('returns the matching option or null once it has been retired', () => {
    const opts = [{ id: 's1', text: 'x', subject: null }];
    expect(findPromptOption(opts, 's1')).toBe(opts[0]);
    expect(findPromptOption(opts, 's9')).toBeNull();
  });
});

// A local key names a slot, not a text: `daily`, or the part or person the day's pick names.
// When the pick moves, the key resolves to another text or to nothing. The prompt detail screen
// depends on this: it keeps the option it first resolved for a key instead of resolving the key
// again on every render.
describe("the day's pick is keyed by its slot, not its text", () => {
  const generalPool: GeneratedPrompt[] = [0, 1, 2, 3].map((i) => ({
    id: `general:${i}`,
    text: `general ${i}`,
    source: 'general',
    subject: null,
  }));
  const seededPool: GeneratedPrompt[] = [
    { id: 'seed:focus:0', text: 'seed 0', source: 'general', subject: null },
    ...generalPool,
  ];
  const partPool: GeneratedPrompt[] = [
    { id: 'part:p1', text: 'about p1', source: 'part', subject: { kind: 'part', id: 'p1' } },
    { id: 'part:p9', text: 'about p9', source: 'part', subject: { kind: 'part', id: 'p9' } },
  ];
  const resolve = (generated: GeneratedPrompt[], localDay: number, key: string) =>
    findPromptOption(selectHomePromptOptions({ serverPrompts: [], generated, localDay, firstSession: null }), key);

  it('resolves daily to another text when the seed arrives or the day turns', () => {
    expect(resolve(generalPool, 0, 'daily')?.text).toBe('general 0');
    expect(resolve(seededPool, 0, 'daily')?.text).toBe('seed 0');
    expect(resolve(generalPool, 1, 'daily')?.text).toBe('general 1');
  });

  it('stops resolving a subject key once the pick moves off it', () => {
    const grownPool: GeneratedPrompt[] = [
      ...partPool,
      { id: 'part:p3', text: 'about p3', source: 'part', subject: { kind: 'part', id: 'p3' } },
    ];
    expect(resolve(partPool, 3, 'part:p9')?.text).toBe('about p9');
    expect(resolve(grownPool, 3, 'part:p9')).toBeNull();
  });
});
