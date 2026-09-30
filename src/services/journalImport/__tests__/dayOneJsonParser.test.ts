import { parseJournalExport } from '../parseJournalExport';
import { OPTIONS, fixture, summarize } from './journalExportTestKit';

function parse(content: string) {
  return summarize(parseJournalExport({ format: 'dayone_json', content }, OPTIONS));
}

describe('Day One JSON export', () => {
  it('parses the fixture into dated entries, dropping photo-only ones', () => {
    expect(parse(fixture('dayone-journal.json'))).toEqual({
      ok: true,
      warnings: ['entry_skipped_empty'],
      entries: [
        {
          text:
            '# Hard day at work\n\nMy manager moved the deadline again. A part of me wanted to quit on the spot!\n\nAnother part just wanted to hide.',
          occurredAt: '2024-01-15T14:30:00.000Z',
          sourceFormat: 'dayone_json',
          parseWarnings: ['media_removed'],
        },
        {
          text: 'Morning pages. Slept badly and the anxious one was loud before I even got up.',
          occurredAt: '2024-01-16T08:15:00.000Z',
          sourceFormat: 'dayone_json',
          parseWarnings: [],
        },
        {
          text: 'Wrote this on the train, the date got mangled somehow.',
          occurredAt: null,
          sourceFormat: 'dayone_json',
          parseWarnings: ['date_unparseable'],
        },
      ],
    });
  });

  it('keeps an entry with no creationDate as undated', () => {
    const result = parse(JSON.stringify({ entries: [{ text: 'No date at all.' }] }));
    expect(result.ok && result.entries[0]?.occurredAt).toBeNull();
  });

  it('fails a truncated export as truncated, never as an empty success', () => {
    expect(parse(fixture('dayone-truncated.json'))).toEqual({
      ok: false,
      failure: 'truncated',
      warnings: [],
    });
  });

  it.each(['not json at all', '{"entries": []}}', '{"entries": [ {"text": "a", } ]'])(
    'fails unreadable JSON %p as malformed',
    (content) => {
      expect(parse(content)).toMatchObject({ ok: false, failure: 'malformed' });
    },
  );

  it.each(['[]', '"text"', 'null', '{"entries": {}}', '{"metadata": {}}'])(
    'fails JSON without an entries array (%p) as unrecognized',
    (content) => {
      expect(parse(content)).toMatchObject({ ok: false, failure: 'unrecognized_structure' });
    },
  );

  it('fails an export with zero entries', () => {
    expect(parse('{"metadata": {"version": "1.0"}, "entries": []}')).toMatchObject({
      ok: false,
      failure: 'no_entries',
    });
  });

  it('skips non-object entries and treats non-string text as empty', () => {
    const content = JSON.stringify({ entries: [5, [], { text: 42 }, { text: 'Kept.' }] });
    expect(parse(content)).toMatchObject({
      ok: true,
      warnings: ['entry_skipped_malformed', 'entry_skipped_malformed', 'entry_skipped_empty'],
      entries: [{ text: 'Kept.' }],
    });
  });

  it('treats braces inside strings, including escaped quotes, as text when checking truncation', () => {
    expect(parse('{"entries": [{"text": "a \\"{[\\" b"}]}')).toMatchObject({
      ok: true,
      entries: [{ text: 'a "{[" b' }],
    });
    expect(parse('{"entries": [{"text": "cut \\" off')).toMatchObject({
      ok: false,
      failure: 'truncated',
    });
  });
});
