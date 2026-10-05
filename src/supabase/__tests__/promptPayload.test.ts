/**
 * parsePromptPayload (GOO-941): the one reader of `prompts.payload`. Fixtures copy the shapes
 * production holds: until GOO-939's repair every merge payload was a JSON *string* scalar, so
 * the reason and suggested name never reached the app.
 */
import { parsePromptPayload } from '../promptPayload';

describe('parsePromptPayload', () => {
  it('reads a detect-duplicates object payload', () => {
    expect(
      parsePromptPayload({ suggestedName: 'The Protector', confidence: 0.82, reason: 'Both guard against rejection.' }),
    ).toEqual({ suggestedName: 'The Protector', confidence: 0.82, reason: 'Both guard against rejection.' });
  });

  it('reads a relationship-guard payload without confidence, keeping its source', () => {
    expect(parsePromptPayload({ suggestedName: 'Teddy', reason: 'Same brother.', source: 'relationship_guard' })).toEqual({
      suggestedName: 'Teddy',
      reason: 'Same brother.',
      source: 'relationship_guard',
    });
  });

  it('reads an analyze payload with no suggested name', () => {
    expect(parsePromptPayload({ reason: 'You named this part yourself.', source: 'analyze' })).toEqual({
      reason: 'You named this part yourself.',
      source: 'analyze',
    });
  });

  it('parses a JSON string scalar, the shape every pre-GOO-939 merge row has', () => {
    const scalar = JSON.stringify({ suggestedName: 'The Unplugged Part', confidence: 0.7, reason: 'Both go numb.' });
    expect(parsePromptPayload(scalar)).toEqual({
      suggestedName: 'The Unplugged Part',
      confidence: 0.7,
      reason: 'Both go numb.',
    });
  });

  it('keeps a source entry id when the worker wrote one', () => {
    expect(parsePromptPayload({ reason: 'r', entryId: 'entry-1' })?.entryId).toBe('entry-1');
  });

  it('reads only bounded quote-back data with a known subject and source entry', () => {
    expect(parsePromptPayload({
      source: 'quote_back',
      subject: { kind: 'situation', id: 'subject-1' },
      quoted_snippet: 'I kept replaying the meeting.',
      source_entry_id: 'entry-1',
    })).toEqual({
      source: 'quote_back',
      subject: { kind: 'situation', id: 'subject-1' },
      quotedSnippet: 'I kept replaying the meeting.',
      sourceEntryId: 'entry-1',
    });
  });

  it('drops malformed or oversized quote-back fields', () => {
    const payload = parsePromptPayload({
      source: 'quote_back',
      subject: { kind: 'unknown', id: 'subject-1' },
      quoted_snippet: 'x'.repeat(181),
      source_entry_id: 'entry-1',
    });
    expect(payload).toEqual({ source: 'quote_back', sourceEntryId: 'entry-1' });
  });

  it('drops a blank entry id', () => {
    expect(parsePromptPayload({ reason: 'r', entryId: '  ' })?.entryId).toBeUndefined();
  });

  it.each([
    ['plain text', 'text'],
    ['bad JSON', '{"suggestedName":'],
    ['a JSON string that holds an array', '["a"]'],
    ['a JSON string that holds a string', '"hello"'],
    ['a number', 42],
    ['an array', ['a']],
    ['null', null],
    ['undefined', undefined],
    ['an empty string', ''],
  ])('treats %s as no payload', (_label, value) => {
    expect(parsePromptPayload(value)).toBeNull();
  });

  it('blanks mistyped fields so the UI never calls .trim() on a number', () => {
    expect(
      parsePromptPayload({ suggestedName: 123, confidence: 'high', reason: false, entryId: 7, source: {}, extra: 'x' }),
    ).toEqual({});
  });
});
