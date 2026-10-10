import {
  composeShareText,
  contentMenuTriggerHint,
  contentMenuTriggerLabel,
  defaultShareFields,
  entryFields,
  GENERATED_NOTE,
  insightFields,
  mentionFields,
  partFields,
  type CopyableField,
} from '../contentActions';
import type { Insight, JournalEntry, Mention, Part } from '../../data/model';

const entry = (over: Partial<JournalEntry> = {}): JournalEntry => ({
  id: 'e1',
  transcript: 'I kept replaying the meeting.',
  status: 'enriched',
  partsCount: 0,
  ...over,
});

const part = (over: Partial<Part> = {}): Part => ({
  id: 'p1',
  name: 'The Lighthouse',
  canonicalName: 'the_lighthouse',
  roleCategory: 'MANAGER',
  frequency: 2,
  color: '#000',
  ...over,
});

const mention = (over: Partial<Mention> = {}): Mention => ({
  id: 'm1',
  name: 'Sam',
  type: 'person',
  ...over,
});


const insight = (over: Partial<Insight> = {}): Insight => ({
  id: 'i1',
  type: 'pattern',
  title: 'A pattern in your week',
  body: 'Something recurs on Sundays.',
  priority: 1,
  isRead: false,
  evidence: [],
  parts: [],
  ...over,
});

describe('entryFields', () => {
  it('marks the transcript as the user’s and the analysis as generated', () => {
    // The distinction that matters once content leaves the app: a transcript is what
    // they said, a summary is a model's reading of it.
    const fields = entryFields(
      entry({ title: 'A Hard Meeting', analysis: { summary: 'You replayed it.' } }),
    );
    expect(fields.find((f) => f.id === 'transcript')?.source).toBe('you');
    expect(fields.find((f) => f.id === 'summary')?.source).toBe('goodparts');
    expect(fields.find((f) => f.id === 'title')?.source).toBe('goodparts');
  });

  // GOO-763: the reflection is the model's reading too, and sits beside the transcript it reads.
  it('offers the reflection as a generated field, after the transcript and before the summary', () => {
    const fields = entryFields(
      entry({ analysis: { summary: 'You replayed it.', reflection: 'It sounds like a part of you… What does it want?' } }),
    );
    expect(fields.map((f) => f.id)).toEqual(['transcript', 'reflection', 'summary']);
    expect(fields.find((f) => f.id === 'reflection')).toMatchObject({ label: 'Reflection', source: 'goodparts' });
  });

  it('omits fields with nothing in them', () => {
    // A menu row that copies an empty string gives no feedback about why nothing landed.
    const fields = entryFields(entry());
    expect(fields.map((f) => f.id)).toEqual(['transcript']);
  });

  it('treats whitespace as empty', () => {
    expect(entryFields(entry({ transcript: '   ' }))).toEqual([]);
  });

  it('flattens themes and parts into something readable when pasted', () => {
    const fields = entryFields(
      entry({
        analysis: { themes: ['work', 'belonging'] },
        parts: [{ name: 'The Lighthouse', roleCategory: 'MANAGER' }],
      }),
    );
    expect(fields.find((f) => f.id === 'themes')?.value).toBe('work, belonging');
    // Role included: a bare list of names loses what the analysis actually said.
    expect(fields.find((f) => f.id === 'parts')?.value).toBe('The Lighthouse (MANAGER)');
  });

  it('omits themes and parts when the arrays are empty rather than copying ""', () => {
    const fields = entryFields(entry({ analysis: { themes: [] }, parts: [] }));
    expect(fields.map((f) => f.id)).not.toContain('themes');
    expect(fields.map((f) => f.id)).not.toContain('parts');
  });
});

describe('partFields', () => {
  it('prefers the cumulative summary over the latest-entry description', () => {
    // Matches what the screen itself renders.
    const fields = partFields(part({ summary: 'Cumulative', description: 'Latest' }));
    expect(fields.find((f) => f.id === 'summary')?.value).toBe('Cumulative');
  });

  it('falls back to the description when there is no summary', () => {
    expect(partFields(part({ description: 'Latest' })).find((f) => f.id === 'summary')?.value).toBe(
      'Latest',
    );
  });

  it('treats the part name as the user’s', () => {
    // Parts are renameable (GOO-315/348); the name is the one field most likely theirs.
    expect(partFields(part()).find((f) => f.id === 'name')?.source).toBe('you');
  });
});

describe('mentionFields', () => {
  it('treats the mention name as the user’s, since it is renameable', () => {
    expect(mentionFields(mention()).find((f) => f.id === 'name')?.source).toBe('you');
  });

  it('falls back to the canonical name when there is no display name', () => {
    const fields = mentionFields({ canonicalName: 'sam', type: 'person' });
    expect(fields.find((f) => f.id === 'name')?.value).toBe('sam');
  });

  it('omits a relationship that was never detected', () => {
    expect(mentionFields(mention()).map((f) => f.id)).not.toContain('relationship');
  });
});

describe('insightFields', () => {
  it('omits the detail field entirely when the insight has no expanded copy', () => {
    const fields = insightFields({ title: 'Push and pull', body: 'crashed.' });
    expect(fields.find((f) => f.id === 'detail')).toBeUndefined();
  });

  it('flattens entry-citation tokens to parenthesized evidence labels in copy text (GOO-455, GOO-1010)', () => {
    const id = '11111111-2222-3333-4444-555555555555';
    const fields = insightFields({
      title: 'Push and pull',
      body: `crashed again [entry:${id}].`,
      detailBody: `it began [entry:${id}] and kept going.`,
      evidence: [{ id, title: 'Sunday scaries' }],
    });
    expect(fields.find((f) => f.id === 'body')?.value).toBe('crashed again (Sunday scaries).');
    expect(fields.find((f) => f.id === 'detail')?.value).toBe('it began (Sunday scaries) and kept going.');
  });

  it('marks both halves as generated, because both are', () => {
    for (const f of insightFields(insight())) expect(f.source).toBe('goodparts');
  });

  it('includes distinct long-form detail and omits a duplicate of the card body', () => {
    expect(insightFields(insight({ detailBody: 'A fuller reflection.' })).map((f) => f.id)).toEqual([
      'title',
      'body',
      'detail',
    ]);
    expect(insightFields(insight({ detailBody: 'Something recurs on Sundays.' })).map((f) => f.id)).toEqual([
      'title',
      'body',
    ]);
  });
});

describe('composeShareText', () => {
  const mine: CopyableField = { id: 't', label: 'Transcript', value: 'My words.', source: 'you' };
  const theirs: CopyableField = { id: 's', label: 'Summary', value: 'A reading.', source: 'goodparts' };

  it('labels each block, because the reader did not choose any of this', () => {
    const text = composeShareText('12 March', [mine, theirs]);
    expect(text).toContain('12 March');
    expect(text).toContain('Transcript\nMy words.');
    expect(text).toContain('Summary\nA reading.');
  });

  it('accounts for generated content when any is included', () => {
    expect(composeShareText(null, [mine, theirs])).toContain(GENERATED_NOTE);
  });

  it('adds no disclaimer when sharing only the user’s own words', () => {
    // A transcript alone is entirely theirs. A note would be noise, and slightly untrue.
    expect(composeShareText(null, [mine])).not.toContain(GENERATED_NOTE);
    expect(composeShareText(null, [mine])).toBe('Transcript\nMy words.');
  });

  it('returns nothing when there is nothing to share', () => {
    expect(composeShareText('Heading', [])).toBe('');
    expect(composeShareText('Heading', [{ ...mine, value: '   ' }])).toBe('');
  });

  it('omits an absent or blank heading rather than leaving a gap', () => {
    expect(composeShareText(null, [mine]).startsWith('Transcript')).toBe(true);
    expect(composeShareText('   ', [mine]).startsWith('Transcript')).toBe(true);
  });

  it('trims each value so a stray newline does not open a hole in the text', () => {
    const padded: CopyableField = { ...mine, value: '\n  My words.  \n' };
    expect(composeShareText(null, [padded])).toBe('Transcript\nMy words.');
  });
});

describe('defaultShareFields', () => {
  it('includes everything present by default', () => {
    const fields = entryFields(entry({ analysis: { summary: 'A reading.' } }));
    expect(defaultShareFields(fields)).toHaveLength(fields.length);
  });

  it('returns a copy, so a caller cannot mutate the screen’s field list', () => {
    const fields = entryFields(entry());
    const shared = defaultShareFields(fields);
    shared.pop();
    expect(fields).toHaveLength(1);
  });
});

describe('the menu trigger (GOO-787)', () => {
  it('says copy and share for shareable content', () => {
    expect(contentMenuTriggerLabel(true, true, 'entry')).toBe('Copy or share this entry');
    expect(contentMenuTriggerHint(true, true)).toBe('Opens a menu of things you can copy or share');
  });

  it('says copy only for content that is never shared', () => {
    expect(contentMenuTriggerLabel(true, false, 'entry')).toBe('Copy from this entry');
    expect(contentMenuTriggerHint(true, false)).toBe('Opens a menu of things you can copy');
  });

  it('says actions when there is nothing to copy', () => {
    expect(contentMenuTriggerLabel(false, true, 'prompt')).toBe('Options for this prompt');
    expect(contentMenuTriggerLabel(false, false, 'prompt')).toBe('Options for this prompt');
    expect(contentMenuTriggerHint(false, false)).toBe('Opens a menu of actions');
  });

  // GOO-1040: the clause is the caller's copy (the entry's comes from the reviewed delete module).
  it('names the actions below the fields in the caller’s words', () => {
    expect(contentMenuTriggerHint(true, true, 'and more')).toBe('Opens a menu of things you can copy or share, and more');
    expect(contentMenuTriggerHint(true, false, 'and more')).toBe('Opens a menu of things you can copy, and more');
    expect(contentMenuTriggerHint(false, true, 'and more')).toBe('Opens a menu of actions');
    expect(contentMenuTriggerHint(true, true)).toBe('Opens a menu of things you can copy or share');
  });
});
