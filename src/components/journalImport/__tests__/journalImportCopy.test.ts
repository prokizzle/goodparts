import {
  IMPORT_COPY,
  importDateLabel,
  importedEntryLabel,
  importDateRangeLabel,
  importNoteText,
  importProblemText,
  importRefusalText,
  importSnippet,
  type ImportProblem,
} from '../journalImportCopy';
import type { ImportNoteCode } from '../../../services/journalImport/importReview';
import type { ImportRefusalKind } from '../../../services/journalImport/importRefusal';

const NOTE_CODES: ImportNoteCode[] = [
  'date_unparseable', 'date_out_of_range', 'time_assumed', 'timezone_assumed', 'media_removed',
  'assistant_turns_removed', 'no_entry_boundaries', 'entry_skipped_empty', 'entry_skipped_malformed',
  'truncated_tail_dropped', 'entry_too_short', 'entry_too_long', 'over_entry_limit', 'over_import_size',
  'control_chars_removed',
];
const PROBLEMS: ImportProblem[] = [
  'empty_input', 'undecodable', 'unsupported_format', 'malformed', 'truncated', 'unrecognized_structure',
  'no_entries', 'nothing_importable', 'nothing_selected', 'payload_too_large', 'archive', 'file_too_big', 'file_unreadable',
];
const REFUSALS: ImportRefusalKind[] = ['withdrawn', 'already_imported', 'account_changed', 'entry_refused', 'too_large', 'unavailable', 'failed'];

const ALL_STRINGS: string[] = [
  ...(Object.values(IMPORT_COPY) as unknown[]).filter((v): v is string => typeof v === 'string'),
  ...NOTE_CODES.flatMap((c) => [importNoteText(c, 1), importNoteText(c, 3)]),
  ...PROBLEMS.map(importProblemText),
  ...REFUSALS.map((kind) => importRefusalText({ kind, code: null, entryIndex: null, retryable: false, report: false })),
];

describe('journal import copy', () => {
  it('keeps the house style: curly apostrophes and no spaced em dash', () => {
    for (const text of ALL_STRINGS) {
      expect(text).not.toMatch(/'/);
      expect(text).not.toMatch(/ — /);
      expect(text.trim()).toBe(text);
      expect(text.length).toBeGreaterThan(0);
    }
  });

  it('calls parts from past writing suggestions, and never a failure a success', () => {
    expect(IMPORT_COPY.suggestionsEyebrow).toBe('Suggested from your past writing');
    expect(IMPORT_COPY.suggestionsHonesty).toMatch(/Nothing joins your parts map until you keep it/);
    for (const problem of PROBLEMS) expect(importProblemText(problem)).not.toMatch(/ready|success|done/i);
    for (const kind of REFUSALS) {
      expect(importRefusalText({ kind, code: null, entryIndex: null, retryable: false, report: false })).not.toMatch(/brought in your|success/i);
    }
  });

  it('counts in words', () => {
    expect(IMPORT_COPY.reviewTitle(1)).toBe('1 entry ready to bring in');
    expect(IMPORT_COPY.reviewTitle(12)).toBe('12 entries ready to bring in');
    expect(IMPORT_COPY.confirm(2)).toBe('Bring in 2 entries');
    expect(IMPORT_COPY.undated(1)).toBe('1 entry has no date and will be marked Imported.');
    expect(IMPORT_COPY.undated(2)).toBe('2 entries have no date and will be marked Imported.');
    expect(IMPORT_COPY.leftOutByYou(1)).toBe('You’ve left out 1 entry.');
    expect(IMPORT_COPY.progressLine({ settled: 3, total: 10 })).toBe('3 of 10 entries read');
    expect(IMPORT_COPY.failedLine(1)).toBe('1 entry couldn’t be read.');
    expect(IMPORT_COPY.seenIn(1)).toBe('From 1 entry');
    expect(IMPORT_COPY.addsTo('The Planner')).toBe('Adds to The Planner');
    expect(importNoteText('entry_too_short', 1)).toBe('1 entry has fewer than 5 words and was left out.');
    expect(importNoteText('entry_too_short', 2)).toBe('2 entries have fewer than 5 words and were left out.');
  });

  it('names a refused entry one-based, as the review list numbers it', () => {
    expect(importRefusalText({ kind: 'entry_refused', code: 'import_entry_too_short', entryIndex: 0, retryable: false, report: true })).toBe(
      'Entry 1 couldn’t be accepted, so nothing was brought in. Leave it out and try again.',
    );
  });

  it('labels dates and ranges', () => {
    expect(importDateLabel(null)).toBe('Undated');
    expect(importDateLabel('2024-03-02T12:00:00.000Z')).toBe('Mar 2, 2024');
    expect(importDateRangeLabel(null)).toBeNull();
    expect(importDateRangeLabel({ earliest: '2024-03-02T12:00:00.000Z', latest: '2024-03-02T13:00:00.000Z' })).toBe('Written Mar 2, 2024');
    expect(importDateRangeLabel({ earliest: '2023-01-05T12:00:00.000Z', latest: '2024-03-02T12:00:00.000Z' })).toBe(
      'Written Jan 5, 2023 to Mar 2, 2024',
    );
  });

  it('shortens an entry to one line', () => {
    expect(importSnippet('  short\n\nentry  ')).toBe('short entry');
    const long = importSnippet(`${'word '.repeat(40)}`);
    expect(long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThanOrEqual(91);
  });
});

describe('importedEntryLabel', () => {
  it('names an imported entry for a screen reader, with its date when it has one', () => {
    expect(importedEntryLabel(undefined, 'Wed, Apr 5')).toBe('Imported entry from Wed, Apr 5');
    expect(importedEntryLabel('Old notes', 'Wed, Apr 5')).toBe('Old notes, imported entry from Wed, Apr 5');
    expect(importedEntryLabel('Old notes', null)).toBe('Old notes, imported entry');
    expect(importedEntryLabel(undefined, null)).toBe('Imported entry');
  });
});
