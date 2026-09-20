import { generateSessionPrep, sessionPrepMarkdown, type SessionPrepInput, type SessionPrepPacket } from '../sessionPrep';

const window = { start: '2026-09-01', end: '2026-09-20' };
const read = <T>(rows: T[]) => ({ window, complete: true, rows });
function input(): SessionPrepInput {
  return { window, entries: { window, complete: true, count: 0 }, parts: read([]), cooccurrences: read([]), prompts: read([]) };
}

it('produces an honest empty packet and provenance', () => {
  const packet = generateSessionPrep(input());
  expect(packet.parts).toEqual([]);
  expect(packet.provenance).toBe('Generated from 0 entries. No transcripts, audio or conversation text included.');
  expect(sessionPrepMarkdown(packet)).toContain('No parts recorded in this window.');
  expect(sessionPrepMarkdown(packet)).toContain('No co-occurrences recorded in this window.');
  expect(sessionPrepMarkdown(packet)).toContain('No open prompts in this window.');
});
it('selects summary fields and uses chronological observed stance labels without guesses', () => {
  const source = input();
  source.entries.count = 3;
  source.parts = read([
    { name: 'Planner', stances: [{ date: '2026-09-19', stance: 'curious' }, { date: '2026-09-02', stance: 'critical' }], transcript: 'SECRET', audioUrl: 'SECRET', summary: 'SECRET' },
    { name: 'Quiet', stances: [{ date: '2026-09-03', stance: null }, { date: '2026-09-04', stance: 'future-label' }] },
    { name: 'Watchful', stances: [{ date: '2026-09-03', stance: 'observing' }] },
    { name: 'Steady', stances: [{ date: '2026-09-03', stance: 'curious' }, { date: '2026-09-04', stance: 'curious' }] },
  ]);
  source.cooccurrences = read([{ first: { name: 'Planner' }, second: { name: 'Quiet' }, count: 2, sample_entry_ids: ['SECRET'] }]);
  source.prompts = read([{ text: 'What would help?', transcript: 'SECRET' }]);
  const before = JSON.stringify(source);
  const packet = generateSessionPrep(source);
  expect(packet.parts[0]).toEqual({ name: 'Planner', stanceLabels: ['critical', 'curious'] });
  expect(packet.parts[1].stanceLabels).toEqual([]);
  expect(packet.parts[2].stanceLabels).toEqual(['observing']);
  expect(packet.parts[3].stanceLabels).toEqual(['curious']);
  expect(JSON.stringify(packet)).not.toContain('SECRET');
  expect(JSON.stringify(source)).toBe(before);
  expect(sessionPrepMarkdown(packet)).toContain('critical then curious');
  expect(sessionPrepMarkdown(packet)).toContain('Planner + Quiet');
});
it('keeps every part in a large window and escapes Markdown content', () => {
  const source = input(); source.entries.count = 1;
  source.parts = read(Array.from({ length: 200 }, (_, i) => ({ name: `Part ${i}`, stances: [] })));
  source.prompts = read([{ text: '[open](https://example.test) <img>\n# heading *bold*' }]);
  const packet = generateSessionPrep(source);
  expect(packet.parts).toHaveLength(200);
  const md = sessionPrepMarkdown(packet);
  expect(md).toContain('Part 199');
  expect(md).toContain('\\[open\\]\\(https://example\\.test\\) &lt;img&gt; \\# heading \\*bold\\*');
});
it.each(['entries', 'parts', 'cooccurrences', 'prompts'] as const)('rejects incomplete or mismatched %s reads', key => {
  const source = input(); source[key].complete = false;
  expect(() => generateSessionPrep(source)).toThrow('Incomplete');
  source[key].complete = true; source[key].window = { ...window, end: '2026-09-19' };
  expect(() => generateSessionPrep(source)).toThrow('window');
});
it.each(['2026-02-30', 'invalid', '2026-09-21'])('rejects an invalid or reversed window: %s', start => {
  expect(() => generateSessionPrep({ ...input(), window: { ...window, start } })).toThrow();
});
it.each([null, -1, 1.5, NaN])('rejects an unverified entry count: %s', count => {
  const source = input(); source.entries.count = count;
  expect(() => generateSessionPrep(source)).toThrow();
});
it('rejects observations outside the window and summaries inconsistent with zero entries', () => {
  const source = input(); source.parts = read([{ name: 'Planner', stances: [] }]);
  expect(() => generateSessionPrep(source)).toThrow();
  source.entries.count = 1; source.parts.rows[0].stances.push({ date: '2026-08-01', stance: 'curious' });
  expect(() => generateSessionPrep(source)).toThrow();
});

it.each([0, 4, 1.5])('rejects invalid co-occurrence counts: %s', count => {
  const source = input(); source.entries.count = 3;
  source.cooccurrences = read([{ first: { name: 'A' }, second: { name: 'B' }, count }]);
  expect(() => generateSessionPrep(source)).toThrow('co-occurrence');
});
it('rejects missing text, invalid end dates, mismatched starts and invalid observation dates', () => {
  const source = input(); source.prompts = read([{ text: '  ' }]);
  expect(() => generateSessionPrep(source)).toThrow('text');
  expect(() => generateSessionPrep({ ...input(), window: { ...window, end: 'bad' } })).toThrow('window');
  const mismatched = input(); mismatched.parts.window = { ...window, start: '2026-09-02' };
  expect(() => generateSessionPrep(mismatched)).toThrow('window');
  for (const date of ['bad', '2026-10-01']) {
    const invalid = input(); invalid.entries.count = 1;
    invalid.parts = read([{ name: 'A', stances: [{ date, stance: 'observing' }] }]);
    expect(() => generateSessionPrep(invalid)).toThrow('Stance');
  }
  const empty = input(); empty.cooccurrences = read([{ first: { name: 'A' }, second: { name: 'B' }, count: 1 }]);
  expect(() => generateSessionPrep(empty)).toThrow('empty');
});
it('has no raw-content keys in the public packet type', () => {
  const safe: Extract<keyof SessionPrepPacket, 'transcript' | 'audio' | 'audioUrl' | 'conversation' | 'entries'> extends never ? true : false = true;
  expect(safe).toBe(true);
});
