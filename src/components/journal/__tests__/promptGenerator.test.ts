import {
  generatePrompts,
  pickPrompt,
  pickCardPrompt,
  GENERAL_PROMPTS,
  type GeneratedPrompt,
} from '../promptGenerator';

describe('pickCardPrompt', () => {
  const server = [
    { id: 'pr1', text: 'Tell me more about The Critic.' },
    { id: 'pr2', text: "What's alive with Mom?" },
  ];

  it('falls back to the reflective text (no id) when there are no server prompts', () => {
    expect(pickCardPrompt([], 'reflect text')).toEqual({ text: 'reflect text', id: null });
  });

  it('prefers the top-ranked server prompt and returns its id', () => {
    expect(pickCardPrompt(server, 'reflect text')).toEqual({
      text: 'Tell me more about The Critic.',
      id: 'pr1',
    });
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
