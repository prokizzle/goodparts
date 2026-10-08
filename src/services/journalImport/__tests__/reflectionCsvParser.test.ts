import { parseJournalExport } from '../parseJournalExport';
import { OPTIONS, fixture, summarize } from './journalExportTestKit';

function parse(content: string) {
  return summarize(parseJournalExport({ format: 'reflection_csv', content }, OPTIONS));
}

const FIXTURE_ENTRIES = [
  {
    text: 'Today was a great day! I felt grateful & calm.\n\nKey insights:\n- Consistency beats intensity',
    occurredAt: '2024-01-15T14:30:00.000Z',
    sourceFormat: 'reflection_csv',
    parseWarnings: [],
  },
  {
    text: 'Plain text, with a comma\nand a second line.',
    occurredAt: '2024-02-01T19:00:00.000Z',
    sourceFormat: 'reflection_csv',
    parseWarnings: ['time_assumed'],
  },
  {
    text: 'No usable date column here.',
    occurredAt: '2024-02-03T22:40:00.000Z',
    sourceFormat: 'reflection_csv',
    parseWarnings: [],
  },
];

describe('Reflection CSV export', () => {
  it('parses the fixture, converting HTML and falling back to created_at', () => {
    expect(parse(fixture('reflection-export.csv'))).toEqual({
      ok: true,
      warnings: ['entry_skipped_empty'],
      entries: FIXTURE_ENTRIES,
    });
  });

  it('keeps complete rows of a truncated file and says the tail was dropped', () => {
    expect(parse(fixture('reflection-truncated.csv'))).toEqual({
      ok: true,
      warnings: ['entry_skipped_empty', 'truncated_tail_dropped'],
      entries: FIXTURE_ENTRIES,
    });
  });

  it('fails a file cut off before a whole row was read', () => {
    expect(parse('"text,date')).toMatchObject({ ok: false, failure: 'truncated' });
  });

  it('keeps every row when one has a stray quote mid-field', () => {
    expect(parse('text,date\nI am 5" tall,2025-01-01\nSecond,2025-01-02\nThird,2025-01-03\n')).toMatchObject({
      ok: true,
      warnings: [],
      entries: [{ text: 'I am 5" tall' }, { text: 'Second' }, { text: 'Third' }],
    });
  });

  it('reads fractional created_at seconds when the date column is blank', () => {
    expect(parse('text,date,created_at\nhello,,1705331400.5')).toMatchObject({
      ok: true,
      entries: [{ text: 'hello', occurredAt: '2024-01-15T15:10:00.500Z', parseWarnings: [] }],
    });
  });

  it('turns an out-of-range numeric entity into text, not an exception', () => {
    expect(parse('text,date\n<p>hi &#99999999; there</p>,2025-01-01')).toMatchObject({
      ok: true,
      entries: [{ text: 'hi &#99999999; there' }],
    });
  });

  it('reads quoted headers, with commas and doubled quotes inside them (GOO-784)', () => {
    expect(parse('"Mood, 1-5","Text","Notes ""raw""","Date"\n3,"Hello, there",y,2025-01-01')).toMatchObject({
      ok: true,
      entries: [{ text: 'Hello, there' }],
    });
  });

  it('fails a CSV with no text column as unrecognized', () => {
    expect(parse('date,mood\n2024-01-01,ok')).toMatchObject({
      ok: false,
      failure: 'unrecognized_structure',
    });
  });

  it('fails a header-only CSV as no_entries', () => {
    expect(parse('date,text\n')).toMatchObject({ ok: false, failure: 'no_entries' });
  });

  it('skips rows whose column count does not match the header', () => {
    expect(parse('date,text\n2024-01-01,ok,extra\n2024-01-02,fine')).toMatchObject({
      ok: true,
      warnings: ['entry_skipped_malformed'],
      entries: [{ text: 'fine' }],
    });
  });

  it('matches header aliases case-insensitively and puts a title first', () => {
    expect(parse('Title,Content,Created\nNew Year,Fresh start.,2024-01-01T09:00:00Z')).toMatchObject({
      ok: true,
      entries: [{ text: 'New Year\n\nFresh start.', occurredAt: '2024-01-01T09:00:00.000Z' }],
    });
  });

  it('reports an unparseable date when no other date column can stand in', () => {
    expect(parse('text,date,title\nhello there,someday,')).toMatchObject({
      ok: true,
      entries: [{ text: 'hello there', occurredAt: null, parseWarnings: ['date_unparseable'] }],
    });
  });

  it('uses created_at when the date column cannot be read', () => {
    expect(parse('text,date,created_at\nhello there,someday,1705331400')).toMatchObject({
      ok: true,
      entries: [{ occurredAt: '2024-01-15T15:10:00.000Z', parseWarnings: [] }],
    });
  });

  it('keeps a row with no date columns as undated', () => {
    expect(parse('text\nno date column')).toMatchObject({
      ok: true,
      entries: [{ occurredAt: null, parseWarnings: [] }],
    });
  });
});
