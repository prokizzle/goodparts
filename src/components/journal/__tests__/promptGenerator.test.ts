import {
  generatePrompts,
  pickPrompt,
  GENERAL_PROMPTS,
  FOCUS_OPTIONS,
  FOCUS_TEMPLATES,
  isFocusKey,
  findPromptById,
  type GeneratedPrompt,
  type FocusKey,
  type PromptSeed,
} from '../promptGenerator';
import {
  buildPromptOptions,
  filterRecordAnswerablePrompts,
  withoutPendingTakePrompts,
  RECORD_ANSWERABLE_PROMPT_TYPES,
} from '../promptOptions';

describe('isFocusKey', () => {
  it('accepts every taxonomy key', () => {
    for (const o of FOCUS_OPTIONS) expect(isFocusKey(o.key)).toBe(true);
  });

  it('rejects unknown strings and non-strings', () => {
    expect(isFocusKey('bogus')).toBe(false);
    expect(isFocusKey('')).toBe(false);
    expect(isFocusKey(null)).toBe(false);
    expect(isFocusKey(undefined)).toBe(false);
    expect(isFocusKey(42)).toBe(false);
  });
});

describe('buildPromptOptions', () => {
  it('lists the server prompts (priority order) then the daily fallback', () => {
    expect(
      buildPromptOptions(
        [{ id: 'pr1', text: 'A' }, { id: 'pr2', text: 'B' }],
        { text: 'Daily reflection', subject: null },
      ),
    ).toEqual([
      { id: 'pr1', text: 'A', subject: null },
      { id: 'pr2', text: 'B', subject: null },
      { id: null, text: 'Daily reflection', subject: null },
    ]);
  });

  it('returns just the fallback (one option) when there are no server prompts', () => {
    expect(buildPromptOptions([], { text: 'Daily reflection', subject: null })).toEqual([
      { id: null, text: 'Daily reflection', subject: null },
    ]);
  });

  // The gap GOO-379 closed: ServerPrompt has always carried target_kind/target_id and the
  // card threw them away, so a take answering "What is the Caretaker protecting you from?"
  // saved with no record of which part it was about.
  it('carries each prompt’s target through as the subject a take is stored against', () => {
    expect(
      buildPromptOptions(
        [
          { id: 'pr1', text: 'A', targetKind: 'part', targetId: 'p1' },
          { id: 'pr2', text: 'B', targetKind: 'person', targetId: 'm1' },
          { id: 'pr3', text: 'C', targetKind: null, targetId: null },
        ],
        { text: 'Daily reflection', subject: null },
      ),
    ).toEqual([
      { id: 'pr1', text: 'A', subject: { kind: 'part', id: 'p1' } },
      { id: 'pr2', text: 'B', subject: { kind: 'mention', id: 'm1' } },
      { id: 'pr3', text: 'C', subject: null },
      { id: null, text: 'Daily reflection', subject: null },
    ]);
  });

  it('carries a validated quote-back excerpt and source entry to the card option', () => {
    expect(buildPromptOptions([{
      id: 'pr1',
      text: 'What feels different about this now?',
      targetKind: 'person',
      targetId: 'm1',
      payload: { source: 'quote_back', quotedSnippet: 'The meeting kept me up.', sourceEntryId: 'e1' },
    }], { text: 'Daily reflection', subject: null })[0]).toEqual({
      id: 'pr1',
      text: 'What feels different about this now?',
      subject: { kind: 'mention', id: 'm1' },
      quoteBack: { quotedSnippet: 'The meeting kept me up.', sourceEntryId: 'e1' },
    });
  });

  // GOO-716: the fallback used to arrive as bare text, so the daily prompt that names a
  // part ("What is the Critic trying to protect you from?") always saved with no subject.
  it('keeps the daily fallback’s subject so a take is stored against the part it names', () => {
    expect(
      buildPromptOptions([], {
        text: 'What is the Critic trying to protect you from?',
        subject: { kind: 'part', id: 'p1' },
      }),
    ).toEqual([
      {
        id: null,
        text: 'What is the Critic trying to protect you from?',
        subject: { kind: 'part', id: 'p1' },
      },
    ]);
  });

  describe('lead (GOO-379)', () => {
    const lead = { id: 'pr2', text: 'B', subject: { kind: 'part' as const, id: 'p1' } };

    it('promotes the lead to options[0], the first card in the list', () => {
      const out = buildPromptOptions(
        [{ id: 'pr1', text: 'A' }, { id: 'pr2', text: 'B', targetKind: 'part', targetId: 'p1' }],
        { text: 'Daily reflection', subject: null },
        lead,
      );
      expect(out[0]).toEqual(lead);
    });

    it('moves the lead rather than duplicating it when it is one of the server prompts', () => {
      const out = buildPromptOptions(
        [{ id: 'pr1', text: 'A' }, { id: 'pr2', text: 'B', targetKind: 'part', targetId: 'p1' }],
        { text: 'Daily reflection', subject: null },
        lead,
      );
      expect(out.map((o) => o.id)).toEqual(['pr2', 'pr1', null]);
    });

    it('keeps every server prompt when the lead was built locally (null id)', () => {
      const local = { id: null, text: 'About your first entry', subject: null };
      const out = buildPromptOptions(
        [{ id: 'pr1', text: 'A' }],
        { text: 'Daily reflection', subject: null },
        local,
      );
      // Two null-id options now coexist: the local lead and the daily fallback.
      expect(out).toEqual([
        local,
        { id: 'pr1', text: 'A', subject: null },
        { id: null, text: 'Daily reflection', subject: null },
      ]);
    });

    // The degrade case, and the overwhelmingly common one: no lead means the list is
    // byte-for-byte what it was before this feature existed. No placeholder, no gap.
    it('is identical to the un-led result when there is no lead', () => {
      const prompts = [{ id: 'pr1', text: 'A', targetKind: 'part', targetId: 'p1' }];
      const plain = buildPromptOptions(prompts, { text: 'Daily reflection', subject: null });
      expect(buildPromptOptions(prompts, { text: 'Daily reflection', subject: null }, null)).toEqual(plain);
      expect(buildPromptOptions(prompts, { text: 'Daily reflection', subject: null }, undefined)).toEqual(plain);
    });
  });
});

describe('filterRecordAnswerablePrompts', () => {
  const prompts = [
    { id: 'a', text: 'reflect', type: 'reflect' },
    { id: 'b', text: 'gap', type: 'gap_fill' },
    { id: 'c', text: 'enrich', type: 'enrich' },
    { id: 'd', text: 'dup', type: 'disambiguate' },
    { id: 'e', text: 'rename', type: 'rename' },
    { id: 'f', text: 'unknown', type: 'mystery' },
  ];

  it('keeps only record-answerable types, preserving input order', () => {
    expect(filterRecordAnswerablePrompts(prompts).map((p) => p.id)).toEqual(['a', 'b', 'c']);
  });

  it('excludes disambiguate and rename — acted on from the Parts screen, not by recording', () => {
    const ids = filterRecordAnswerablePrompts(prompts).map((p) => p.id);
    expect(ids).not.toContain('d');
    expect(ids).not.toContain('e');
  });

  it('drops unknown/future types (allowlist, not denylist)', () => {
    expect(filterRecordAnswerablePrompts([{ id: 'x', text: '', type: 'mystery' }])).toEqual([]);
  });

  it('exposes the reflect/gap_fill/enrich set', () => {
    expect([...RECORD_ANSWERABLE_PROMPT_TYPES].sort()).toEqual(['enrich', 'gap_fill', 'reflect']);
  });
});

describe('generatePrompts', () => {
  it('builds part, person, and general prompts with stable ids', () => {
    const out = generatePrompts(
      [{ id: 'p1', name: 'the Manager', roleCategory: 'manager' }],
      [
        { id: 'm1', name: 'Danielle' },
        { id: 'm2', name: 'Sam' }, // second person exercises the second template
      ],
    );
    const part = out.find((p) => p.id === 'part:p1');
    const person = out.find((p) => p.id === 'person:m1');
    expect(part?.source).toBe('part');
    expect(part?.text).toContain('the Manager');
    expect(person?.source).toBe('person');
    expect(person?.text).toContain('Danielle');
    expect(out.find((p) => p.id === 'person:m2')?.text).toContain('Sam');
    // general fallbacks are always appended: the first 4 once a part or person exists
    expect(out.filter((p) => p.source === 'general')).toHaveLength(4);
  });

  // GOO-910: the template used to be `TEMPLATES[i % n]`, so the same person's question changed
  // wording whenever the frequency sort moved them. It follows the subject's id now.
  it('chooses each template from the subject id, whatever its position', () => {
    const teddy = { id: 'a5d3eac2', name: 'Teddy' };
    const marisol = { id: '8349f6f7', name: 'Marisol' };
    const cora = { id: 'b1c2d3e4', name: 'Cora' };
    const textOf = (out: GeneratedPrompt[], id: string) => out.find((p) => p.id === id)?.text;

    const one = generatePrompts([], [cora, marisol, teddy]);
    const other = generatePrompts([], [teddy, cora, marisol]);
    const alone = generatePrompts([], [teddy]);

    for (const id of ['person:a5d3eac2', 'person:8349f6f7', 'person:b1c2d3e4']) {
      expect(textOf(other, id)).toBe(textOf(one, id));
    }
    expect(textOf(alone, 'person:a5d3eac2')).toBe(textOf(one, 'person:a5d3eac2'));

    const critic = { id: 'p-critic', name: 'the Critic' };
    const planner = { id: 'p-planner', name: 'the Planner' };
    expect(textOf(generatePrompts([planner, critic], []), 'part:p-critic')).toBe(
      textOf(generatePrompts([critic], []), 'part:p-critic'),
    );
  });

  it('still varies the wording across subjects', () => {
    const people = Array.from({ length: 20 }, (_, i) => ({ id: `m${i}`, name: 'X' }));
    const parts = Array.from({ length: 20 }, (_, i) => ({ id: `p${i}`, name: 'X' }));
    const out = generatePrompts(parts, people);
    expect(new Set(out.filter((p) => p.source === 'person').map((p) => p.text)).size).toBe(2);
    expect(new Set(out.filter((p) => p.source === 'part').map((p) => p.text)).size).toBe(3);
  });

  // GOO-1115 kept the general tail at its old four once a part or person exists, so the ten new
  // general questions do not halve how often the daily pick names one.
  it('keeps the general tail to general:0..3 when the user has parts or people', () => {
    const parts = [{ id: 'p1', name: 'the Manager' }, { id: 'p2', name: 'the Planner' }];
    expect(generatePrompts(parts, []).map((p) => p.id)).toEqual(['part:p1', 'part:p2', 'general:0', 'general:1', 'general:2', 'general:3']);
    expect(generatePrompts([], [{ id: 'm1', name: 'Sam' }]).filter((p) => p.source === 'general').map((p) => p.text)).toEqual(
      GENERAL_PROMPTS.slice(0, 4),
    );
  });

  it('offers the whole general pool while no part or person is named', () => {
    expect(generatePrompts([{ id: 'p1', name: '  ' }], []).map((p) => p.id)).toEqual(
      GENERAL_PROMPTS.map((_, i) => `general:${i}`),
    );
  });

  it('skips blank and missing names', () => {
    const out = generatePrompts(
      [
        { id: 'p1', name: '  ' },
        { id: 'p2' }, // missing name
      ],
      [
        { id: 'm1', name: '' },
        { id: 'm2' }, // missing name
      ],
    );
    expect(out.every((p) => p.source === 'general')).toBe(true);
  });

  it('returns only general prompts when there is no data', () => {
    const out = generatePrompts([], []);
    expect(out).toHaveLength(GENERAL_PROMPTS.length);
    expect(out.every((p) => p.source === 'general')).toBe(true);
  });
});

describe('generatePrompts subjects', () => {
  it('attaches the part or person a templated prompt names', () => {
    const out = generatePrompts(
      [{ id: 'p1', name: 'the Critic' }],
      [{ id: 'm1', name: 'Danielle' }],
    );
    expect(out.find((p) => p.id === 'part:p1')?.subject).toEqual({ kind: 'part', id: 'p1' });
    expect(out.find((p) => p.id === 'person:m1')?.subject).toEqual({ kind: 'mention', id: 'm1' });
  });

  it('gives seed and general prompts no subject (the seed names an archetype, not a part)', () => {
    const out = generatePrompts([], [], { firstPart: 'The Planner', focus: 'stress' });
    expect(out.every((p) => p.subject === null)).toBe(true);
  });
});

describe('pickPrompt', () => {
  const person = (id: string, name: string): GeneratedPrompt => ({
    id: `person:${id}`,
    text: `about ${name}`,
    source: 'person',
    subject: { kind: 'mention', id },
  });
  const part = (id: string): GeneratedPrompt => ({
    id: `part:${id}`,
    text: `about ${id}`,
    source: 'part',
    subject: { kind: 'part', id },
  });
  const general = GENERAL_PROMPTS.map((text, i): GeneratedPrompt => ({ id: `general:${i}`, text, source: 'general', subject: null }));
  const teddy = person('a5d3eac2', 'Teddy');
  const marisol = person('8349f6f7', 'Marisol');
  const cora = person('b1c2d3e4', 'Cora');
  const parts = Array.from({ length: 15 }, (_, i) => part(`p${i}`));
  const others = Array.from({ length: 16 }, (_, i) => person(`m${i}`, `M${i}`));
  /** The pool of the GOO-910 report: 15 parts, 19 mentions, and the general prompts. */
  const pool = (mentionOrder: GeneratedPrompt[]) => [...parts, ...mentionOrder, ...others, ...general];

  it('returns undefined for an empty list', () => {
    expect(pickPrompt([], 5)).toBeUndefined();
  });

  // GOO-910: the pick was `prompts[day % length]`, so a frequency change that reordered the
  // mentions, or Postgres returning a tie the other way round, put another person under the
  // same index.
  it('picks the same prompt whatever order the pool arrives in', () => {
    for (let day = 20700; day < 20760; day += 1) {
      const one = pickPrompt(pool([cora, marisol, teddy]), day);
      expect(pickPrompt(pool([cora, teddy, marisol]), day)).toBe(one);
      expect(pickPrompt([...pool([teddy, cora, marisol])].reverse(), day)).toBe(one);
    }
  });

  it('moves the pick only to a subject that joins the pool, never to another one', () => {
    for (let day = 20700; day < 20760; day += 1) {
      const before = pickPrompt(pool([cora, marisol, teddy]), day);
      for (let n = 0; n < 10; n += 1) {
        const joined = part(`new-${n}`);
        // Parts come first in the pool, so the old index pick would shift every subject.
        const after = pickPrompt([joined, ...pool([cora, marisol, teddy])], day);
        expect([before, joined]).toContain(after);
      }
    }
  });

  it('keeps the pick when a subject that does not win joins the pool', () => {
    const day = 20727;
    const before = pickPrompt(pool([cora, marisol, teddy]), day);
    const losers = Array.from({ length: 40 }, (_, n) => part(`late-${n}`)).filter(
      (p) => pickPrompt([p, ...pool([cora, marisol, teddy])], day) !== p,
    );
    expect(losers.length).toBeGreaterThan(0);
    for (const loser of losers) expect(pickPrompt([loser, ...pool([cora, marisol, teddy])], day)).toBe(before);
  });

  it('turns to another prompt from day to day', () => {
    const picks = new Set<string>();
    for (let day = 20700; day < 20760; day += 1) picks.add(pickPrompt(pool([cora, marisol, teddy]), day)!.id);
    expect(picks.size).toBeGreaterThan(10);
  });

  it('breaks a hash tie by key, so even a collision ignores the order', () => {
    // part:a83xil and part:it8x64 hash the same on day 7.
    const a = part('a83xil');
    const b = part('it8x64');
    expect(pickPrompt([a, b], 7)).toBe(a);
    expect(pickPrompt([b, a], 7)).toBe(a);
  });

  // GOO-910 review: plain FNV-1a barely mixes the last characters, and the general and seed ids
  // ('general:0'..'general:3', 'seed:focus:0/1') differ only in their last one, so their day ranks
  // moved together and the four general prompts won about a third of the days, not two thirds.
  it('gives every prompt a fair share of days, even ids that differ only in their last character', () => {
    const small = [part('0b5c1e2a-7d4f-4c3b-9a8e-1f2d3c4b5a69'), person('6e7f8a9b-0c1d-4e2f-8a3b-4c5d6e7f8091', 'Sam'), ...general];
    const wins = new Map<string, number>();
    const DAYS = 2000;
    for (let day = 20000; day < 20000 + DAYS; day += 1) {
      const id = pickPrompt(small, day)!.id;
      wins.set(id, (wins.get(id) ?? 0) + 1);
    }
    const fair = 1 / small.length;
    const generalShare = general.reduce((sum, g) => sum + (wins.get(g.id) ?? 0), 0) / DAYS;
    expect(generalShare).toBeGreaterThan(general.length * fair - 0.05);
    expect(generalShare).toBeLessThan(general.length * fair + 0.05);
    for (const prompt of small) {
      const share = (wins.get(prompt.id) ?? 0) / DAYS;
      expect(share).toBeGreaterThan(fair - 0.03);
      expect(share).toBeLessThan(fair + 0.03);
    }
  });

  it('handles negative and fractional days', () => {
    expect(pickPrompt(general, -1)).toBe(pickPrompt([...general].reverse(), -1));
    expect(pickPrompt(general, 3.7)).toBe(pickPrompt(general, 3));
  });
});

describe('focus taxonomy', () => {
  it('exposes the exact FOCUS_OPTIONS contract (keys + labels, in order)', () => {
    expect(FOCUS_OPTIONS).toEqual([
      { key: 'stress', label: 'Stress & overwhelm' },
      { key: 'relationships', label: 'Relationships' },
      { key: 'self', label: 'Understanding myself' },
      { key: 'habits', label: 'Habits & patterns' },
    ]);
  });

  it('has a non-empty template array for every focus key', () => {
    FOCUS_OPTIONS.forEach(({ key }) => {
      expect(FOCUS_TEMPLATES[key].length).toBeGreaterThan(0);
    });
  });
});

describe('generatePrompts — onboarding seed fallback (GOO-1115)', () => {
  const seed: PromptSeed = { firstPart: 'Inner Critic', focus: 'stress' };
  const range = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

  it('emits the archetype set, then the focus set, then the general tail, with append-only ids', () => {
    const ids = generatePrompts([], [], seed).map((p) => p.id);
    expect(ids).toEqual([
      ...range('seed:arch:inner-critic:', 8),
      ...range('seed:focus:stress:', 8),
      ...range('general:', GENERAL_PROMPTS.length),
    ]);
  });

  it('uses the approved questions verbatim, the archetype never named', () => {
    const out = generatePrompts([], [], seed);
    expect(out.find((p) => p.id === 'seed:arch:inner-critic:0')?.text).toBe(
      'After your last small mistake, what were the first words in your head?',
    );
    expect(out.find((p) => p.id === 'seed:focus:stress:0')?.text).toBe(FOCUS_TEMPLATES.stress[0]);
    expect(out.some((p) => /critic/i.test(p.text))).toBe(false);
  });

  it('keeps every seed subjectless, so the archetype never becomes a part', () => {
    expect(generatePrompts([], [], seed).every((p) => p.subject === null && p.source === 'general')).toBe(true);
  });

  it('ignores the seed entirely when a real named part exists', () => {
    const out = generatePrompts([{ id: 'p1', name: 'the Manager' }], [], seed);
    expect(out.some((p) => p.id.startsWith('seed:'))).toBe(false);
    expect(out.find((p) => p.id === 'part:p1')?.text).toContain('the Manager');
    expect(out).toHaveLength(1 + 4);
  });

  it('ignores the seed entirely when a real named person exists', () => {
    const out = generatePrompts([], [{ id: 'm1', name: 'Sam' }], seed);
    expect(out.some((p) => p.id.startsWith('seed:'))).toBe(false);
    expect(out.find((p) => p.id === 'person:m1')?.text).toContain('Sam');
  });

  it('gives Someone else (no first part) its own set', () => {
    const out = generatePrompts([], [], { firstPart: null, focus: 'relationships' });
    expect(out.filter((p) => p.id.startsWith('seed:arch:')).map((p) => p.id)).toEqual(range('seed:arch:someone-else:', 8));
    expect(out.filter((p) => p.id.startsWith('seed:focus:')).map((p) => p.id)).toEqual(range('seed:focus:relationships:', 8));
  });

  it('emits no focus set when focus is null', () => {
    const out = generatePrompts([], [], { firstPart: 'The Withdrawer', focus: null });
    expect(out.filter((p) => p.id.startsWith('seed:arch:withdrawer:'))).toHaveLength(8);
    expect(out.some((p) => p.id.startsWith('seed:focus:'))).toBe(false);
  });

  it('gives a blank or unknown first part the Someone else set', () => {
    for (const answers of [{ firstPart: '   ', focus: 'self' as const }, { firstPart: 'The Planner', focus: null }]) {
      const out = generatePrompts([], [], answers);
      expect(out.filter((p) => p.id.startsWith('seed:arch:')).map((p) => p.id)).toEqual(range('seed:arch:someone-else:', 8));
    }
  });

  // What the device reads before onboarding saves anything: not a Someone else answer.
  it('emits no seed when neither answer was given', () => {
    for (const firstPart of [null, '  ']) {
      expect(generatePrompts([], [], { firstPart, focus: null }).map((p) => p.id)).toEqual(range('general:', GENERAL_PROMPTS.length));
    }
  });

  it('ignores an explicit null seed (general prompts only)', () => {
    const out = generatePrompts([], [], null);
    expect(out).toHaveLength(GENERAL_PROMPTS.length);
    expect(out.every((p) => p.source === 'general' && p.id.startsWith('general:'))).toBe(true);
  });

  it('takes every focus set from FOCUS_TEMPLATES', () => {
    (FOCUS_OPTIONS.map((o) => o.key) as FocusKey[]).forEach((focus) => {
      const out = generatePrompts([], [], { firstPart: null, focus });
      expect(out.filter((p) => p.id.startsWith('seed:focus:')).map((p) => p.text)).toEqual([...FOCUS_TEMPLATES[focus]]);
    });
  });

  it('does not throw on an unknown focus key (corrupt/stale persisted value)', () => {
    const out = generatePrompts([], [], { firstPart: 'Inner Critic', focus: 'bogus' as FocusKey });
    expect(out.some((p) => p.id.startsWith('seed:focus:'))).toBe(false);
    expect(out).toHaveLength(8 + GENERAL_PROMPTS.length);
    expect(generatePrompts([], [], { firstPart: null, focus: 'bogus' as FocusKey })).toHaveLength(GENERAL_PROMPTS.length);
  });
});

// GOO-1115: 1.0.2 and 1.0.3 saved the chosen first question by its old id. It still has to open a
// question rather than fall back to the day's pick.
describe('findPromptById', () => {
  const pool = generatePrompts([], [], { firstPart: 'The Perfectionist', focus: 'habits' });

  it('finds a current id as it is', () => {
    expect(findPromptById(pool, 'seed:focus:habits:5')?.id).toBe('seed:focus:habits:5');
    expect(findPromptById(pool, 'general:9')?.id).toBe('general:9');
  });

  it("maps the old first-part id to the archetype set's first question", () => {
    expect(findPromptById(pool, 'seed:part')?.id).toBe('seed:arch:perfectionist:0');
  });

  it('maps an old focus id to the same place in the focus set', () => {
    expect(findPromptById(pool, 'seed:focus:0')?.id).toBe('seed:focus:habits:0');
    expect(findPromptById(pool, 'seed:focus:1')?.id).toBe('seed:focus:habits:1');
  });

  it('keeps the old general ids, which are still general ids', () => {
    for (let i = 0; i < 4; i += 1) expect(findPromptById(pool, `general:${i}`)?.text).toBe(GENERAL_PROMPTS[i]);
  });

  it('finds nothing for an id the pool cannot hold', () => {
    expect(findPromptById(pool, 'general:99')).toBeUndefined();
    expect(findPromptById(generatePrompts([], [], null), 'seed:part')).toBeUndefined();
    expect(findPromptById(generatePrompts([], [], { firstPart: 'The Withdrawer', focus: null }), 'seed:focus:0')).toBeUndefined();
  });
});

describe('withoutPendingTakePrompts (GOO-730)', () => {
  const s1 = { id: 's1' }, s2 = { id: 's2' };
  it('drops a prompt any pending take answers, keeping order, and ignores free takes', () => {
    expect(withoutPendingTakePrompts([s1, s2], [{ promptId: null }, { promptId: 's1' }])).toEqual([s2]);
  });
  it('keeps every prompt when no pending take answers one', () => {
    expect(withoutPendingTakePrompts([s1, s2], [])).toEqual([s1, s2]);
  });
});
