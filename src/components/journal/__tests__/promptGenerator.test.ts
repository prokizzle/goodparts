import {
  generatePrompts,
  pickPrompt,
  buildPromptOptions,
  filterRecordAnswerablePrompts,
  RECORD_ANSWERABLE_PROMPT_TYPES,
  GENERAL_PROMPTS,
  FOCUS_OPTIONS,
  FOCUS_TEMPLATES,
  isFocusKey,
  type GeneratedPrompt,
  type FocusKey,
  type PromptSeed,
} from '../promptGenerator';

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
        'Daily reflection',
      ),
    ).toEqual([
      { id: 'pr1', text: 'A' },
      { id: 'pr2', text: 'B' },
      { id: null, text: 'Daily reflection' },
    ]);
  });

  it('returns just the fallback (one option) when there are no server prompts', () => {
    expect(buildPromptOptions([], 'Daily reflection')).toEqual([
      { id: null, text: 'Daily reflection' },
    ]);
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
    // general fallbacks are always appended
    expect(out.filter((p) => p.source === 'general')).toHaveLength(GENERAL_PROMPTS.length);
  });

  it('rotates templates by index for variety', () => {
    const out = generatePrompts(
      [
        { id: 'a', name: 'A' },
        { id: 'b', name: 'B' },
        { id: 'c', name: 'C' },
        { id: 'd', name: 'D' },
      ],
      [],
    );
    const a = out.find((p) => p.id === 'part:a')!.text;
    const d = out.find((p) => p.id === 'part:d')!.text; // index 3 wraps to template 0
    expect(a.replace('A', 'X')).toBe(d.replace('D', 'X'));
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

describe('pickPrompt', () => {
  const prompts: GeneratedPrompt[] = [
    { id: 'a', text: 'A', source: 'general' },
    { id: 'b', text: 'B', source: 'general' },
    { id: 'c', text: 'C', source: 'general' },
  ];

  it('returns undefined for an empty list', () => {
    expect(pickPrompt([], 5)).toBeUndefined();
  });

  it('rotates deterministically by seed', () => {
    expect(pickPrompt(prompts, 0)?.id).toBe('a');
    expect(pickPrompt(prompts, 1)?.id).toBe('b');
    expect(pickPrompt(prompts, 3)?.id).toBe('a'); // wraps
  });

  it('handles negative seeds', () => {
    expect(pickPrompt(prompts, -1)?.id).toBe('c');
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

describe('generatePrompts — onboarding seed fallback', () => {
  const seed: PromptSeed = { firstPart: 'Inner Critic', focus: 'stress' };

  it('emits firstPart, then focus, then the general tail when parts/people are empty', () => {
    const out = generatePrompts([], [], seed);
    const ids = out.map((p) => p.id);

    // Order: seed:part → seed:focus:* → general:*
    expect(ids[0]).toBe('seed:part');
    expect(ids.slice(1, 1 + FOCUS_TEMPLATES.stress.length)).toEqual(
      FOCUS_TEMPLATES.stress.map((_, i) => `seed:focus:${i}`),
    );
    expect(ids.slice(-GENERAL_PROMPTS.length)).toEqual(
      GENERAL_PROMPTS.map((_, i) => `general:${i}`),
    );

    // firstPart reuses PART_TEMPLATES[0] with the archetype label as the name.
    expect(out.find((p) => p.id === 'seed:part')?.text).toContain('Inner Critic');
    // focus prompts are the standalone FOCUS_TEMPLATES strings verbatim.
    expect(out.find((p) => p.id === 'seed:focus:0')?.text).toBe(FOCUS_TEMPLATES.stress[0]);
  });

  it('ignores the seed entirely when a real named part exists', () => {
    const out = generatePrompts([{ id: 'p1', name: 'the Manager' }], [], seed);
    expect(out.some((p) => p.id.startsWith('seed:'))).toBe(false);
    expect(out.find((p) => p.id === 'part:p1')?.text).toContain('the Manager');
    // Exactly today's behavior: part prompt + general tail, no seed.
    expect(out).toHaveLength(1 + GENERAL_PROMPTS.length);
  });

  it('ignores the seed entirely when a real named person exists', () => {
    const out = generatePrompts([], [{ id: 'm1', name: 'Sam' }], seed);
    expect(out.some((p) => p.id.startsWith('seed:'))).toBe(false);
    expect(out.find((p) => p.id === 'person:m1')?.text).toContain('Sam');
  });

  it('emits only focus prompts when firstPart is null', () => {
    const out = generatePrompts([], [], { firstPart: null, focus: 'relationships' });
    expect(out.some((p) => p.id === 'seed:part')).toBe(false);
    expect(out.filter((p) => p.id.startsWith('seed:focus:'))).toHaveLength(
      FOCUS_TEMPLATES.relationships.length,
    );
  });

  it('emits only the firstPart prompt when focus is null', () => {
    const out = generatePrompts([], [], { firstPart: 'The Withdrawer', focus: null });
    expect(out.find((p) => p.id === 'seed:part')?.text).toContain('The Withdrawer');
    expect(out.some((p) => p.id.startsWith('seed:focus:'))).toBe(false);
  });

  it('emits no seed prompts when firstPart is blank and focus is null', () => {
    const out = generatePrompts([], [], { firstPart: '   ', focus: null });
    expect(out.every((p) => p.source === 'general' && p.id.startsWith('general:'))).toBe(true);
    expect(out).toHaveLength(GENERAL_PROMPTS.length);
  });

  it('ignores an explicit null seed (general prompts only)', () => {
    const out = generatePrompts([], [], null);
    expect(out).toHaveLength(GENERAL_PROMPTS.length);
    expect(out.every((p) => p.source === 'general')).toBe(true);
  });

  it('templates every focus key from FOCUS_TEMPLATES', () => {
    (FOCUS_OPTIONS.map((o) => o.key) as FocusKey[]).forEach((focus) => {
      const out = generatePrompts([], [], { firstPart: null, focus });
      expect(out.filter((p) => p.id.startsWith('seed:focus:')).map((p) => p.text)).toEqual([
        ...FOCUS_TEMPLATES[focus],
      ]);
    });
  });

  it('does not throw on an unknown focus key (corrupt/stale persisted value)', () => {
    // A persisted focus that is not a known key must not crash the render — the
    // defensive lookup drops focus prompts and still yields the general tail.
    const out = generatePrompts([], [], { firstPart: null, focus: 'bogus' as FocusKey });
    expect(out.some((p) => p.id.startsWith('seed:focus:'))).toBe(false);
    expect(out).toHaveLength(GENERAL_PROMPTS.length);
  });
});
