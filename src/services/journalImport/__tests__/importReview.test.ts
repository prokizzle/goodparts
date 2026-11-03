import { IMPORT_CAPS } from '../importCaps';
import { includedNumbers, reviewJournalImport, type ReviewedEntry } from '../importReview';
import type { JournalParseResult, JournalParseWarning, SeedEntryUnit } from '../journalImportTypes';
import { parseJournalExport } from '../parseJournalExport';
import { OPTIONS, fixture } from './journalExportTestKit';

const WORDS = 'a quiet synthetic walk by the water';

function unit(text: string, occurredAt: string | null, parseWarnings: JournalParseWarning[] = []): SeedEntryUnit {
  return { text, occurredAt, sourceFormat: 'rosebud_markdown', parseWarnings };
}

function ok(entries: SeedEntryUnit[], warnings: JournalParseWarning[] = []): JournalParseResult {
  return { ok: true, format: 'rosebud_markdown', entries, warnings };
}

const w = (code: JournalParseWarning['code']): JournalParseWarning => ({ code, detail: 'synthetic detail' });

describe('reviewJournalImport — a parse that failed', () => {
  it('never reads as success, and keeps the warnings that say why', () => {
    const review = reviewJournalImport({
      ok: false,
      format: 'dayone_json',
      failure: { code: 'no_entries', message: 'none' },
      warnings: [w('entry_skipped_empty'), w('entry_skipped_empty')],
    });
    expect(review).toEqual({
      kind: 'failed',
      format: 'dayone_json',
      reason: 'no_entries',
      notes: [{ code: 'entry_skipped_empty', count: 2 }],
      available: [],
    });
  });
});

describe('reviewJournalImport — a clean parse', () => {
  it('sends journal_export, oldest first with undated last, and reports the date range', () => {
    const review = reviewJournalImport(
      ok([unit(`${WORDS} two`, '2024-03-02T12:00:00.000Z'), unit(`${WORDS} undated`, null), unit(`${WORDS} one`, '2023-01-05T12:00:00.000Z')]),
    );
    if (review.kind !== 'ready') throw new Error('expected ready');
    expect(review.sourceKind).toBe('journal_export');
    expect(review.count).toBe(3);
    expect(review.partial).toBe(false);
    expect(review.notes).toEqual([]);
    expect(review.dateRange).toEqual({ earliest: '2023-01-05T12:00:00.000Z', latest: '2024-03-02T12:00:00.000Z' });
    expect(review.undatedCount).toBe(1);
    expect(review.entries.map((e) => e.sourceIndex)).toEqual([2, 0, 1]);
    expect(review.payload).toEqual([
      { text: `${WORDS} one`, occurred_at: '2023-01-05T12:00:00.000Z' },
      { text: `${WORDS} two`, occurred_at: '2024-03-02T12:00:00.000Z' },
      { text: `${WORDS} undated`, occurred_at: null },
    ]);
  });

  it('has no date range when nothing is dated', () => {
    const review = reviewJournalImport(ok([unit(WORDS, null)]));
    expect(review.kind === 'ready' && review.dateRange).toBeNull();
  });

  it('keeps file order among undated and equal dates', () => {
    const review = reviewJournalImport(
      ok([unit(`${WORDS} b`, null), unit(`${WORDS} a`, null), unit(`${WORDS} c`, '2024-01-01T00:00:00.000Z'), unit(`${WORDS} d`, '2024-01-01T00:00:00.000Z')]),
    );
    expect(review.kind === 'ready' && review.entries.map((e) => e.sourceIndex)).toEqual([2, 3, 0, 1]);
  });
});

describe('reviewJournalImport — warnings and caps, so a confirmed import is never refused', () => {
  it('counts per-entry parse warnings on the entries it keeps, and result warnings make it partial', () => {
    const review = reviewJournalImport(
      ok(
        [unit(WORDS, null, [w('date_unparseable')]), unit(WORDS, null, [w('date_unparseable'), w('media_removed')])],
        [w('truncated_tail_dropped')],
      ),
    );
    if (review.kind !== 'ready') throw new Error('expected ready');
    expect(review.partial).toBe(true);
    expect(review.notes).toEqual([
      { code: 'truncated_tail_dropped', count: 1 },
      { code: 'date_unparseable', count: 2 },
      { code: 'media_removed', count: 1 },
    ]);
  });

  it('removes NUL and unpaired surrogates the server would refuse on every retry, and says so', () => {
    const review = reviewJournalImport(ok([unit(`${WORDS}\u0000 again\uD800`, null), unit(WORDS, null)]));
    if (review.kind !== 'ready') throw new Error('expected ready');
    expect(review.payload.map((p) => p.text)).toEqual([`${WORDS} again`, WORDS]);
    expect(JSON.stringify(review.payload)).not.toMatch(/\\u0000|\\ud800/i);
    expect(review.notes).toEqual([{ code: 'control_chars_removed', count: 1 }]);
    expect(review.partial).toBe(false);
  });

  it('judges a cleaned entry by what is left of it', () => {
    const review = reviewJournalImport(ok([unit('\u0000\u0000 four words only here', null), unit(WORDS, null)]));
    if (review.kind !== 'ready') throw new Error('expected ready');
    expect(review.count).toBe(1);
    expect(review.notes).toEqual([{ code: 'entry_too_short', count: 1 }]);
  });

  it('only advisory warnings leave a parse whole', () => {
    const review = reviewJournalImport(ok([unit(WORDS, '2024-01-01T12:00:00.000Z', [w('time_assumed')])]));
    expect(review.kind === 'ready' && review.partial).toBe(false);
  });

  it('leaves out entries under five words or over the length cap, and says so', () => {
    const long = `${WORDS} ${'x'.repeat(IMPORT_CAPS.maxEntryChars)}`;
    const review = reviewJournalImport(ok([unit('too few words here', null), unit(long, null), unit(WORDS, null)]));
    if (review.kind !== 'ready') throw new Error('expected ready');
    expect(review.count).toBe(1);
    expect(review.partial).toBe(true);
    expect(review.notes).toEqual([
      { code: 'entry_too_short', count: 1 },
      { code: 'entry_too_long', count: 1 },
    ]);
  });

  it('keeps the newest entries when there are more than the per-import limit', () => {
    const caps = { ...IMPORT_CAPS, maxEntries: 2 };
    const review = reviewJournalImport(
      ok([unit(WORDS, '2021-01-01T00:00:00.000Z'), unit(WORDS, '2023-01-01T00:00:00.000Z'), unit(WORDS, null), unit(WORDS, '2022-01-01T00:00:00.000Z')]),
      { caps },
    );
    if (review.kind !== 'ready') throw new Error('expected ready');
    expect(review.entries.map((e) => e.sourceIndex)).toEqual([3, 1]);
    expect(review.notes).toEqual([{ code: 'over_entry_limit', count: 2 }]);
    expect(review.available.map((e) => [e.sourceIndex, e.status])).toEqual([
      [0, 'over_limit'],
      [3, 'included'],
      [1, 'included'],
      [2, 'over_limit'],
    ]);
  });

  it('breaks a tie between equal dates by file order when trimming to the limit', () => {
    const caps = { ...IMPORT_CAPS, maxEntries: 1 };
    const same = '2024-01-01T00:00:00.000Z';
    const review = reviewJournalImport(ok([unit(WORDS, same), unit(WORDS, same)]), { caps });
    expect(review.kind === 'ready' && review.entries.map((e) => e.sourceIndex)).toEqual([0]);
  });

  it('stops at the total character cap, newest first, leaving the older ones out', () => {
    const caps = { ...IMPORT_CAPS, maxImportChars: WORDS.length * 2 };
    const review = reviewJournalImport(
      ok([unit(WORDS, '2021-01-01T00:00:00.000Z'), unit(WORDS, '2023-01-01T00:00:00.000Z'), unit(WORDS, '2022-01-01T00:00:00.000Z')]),
      { caps },
    );
    if (review.kind !== 'ready') throw new Error('expected ready');
    expect(review.entries.map((e) => e.sourceIndex)).toEqual([2, 1]);
    expect(review.notes).toEqual([{ code: 'over_import_size', count: 1 }]);
  });

  it('fails rather than sending a payload over the byte cap', () => {
    const caps = { ...IMPORT_CAPS, maxPayloadBytes: 10 };
    expect(reviewJournalImport(ok([unit(WORDS, null)]), { caps })).toMatchObject({
      kind: 'failed',
      format: 'rosebud_markdown',
      reason: 'payload_too_large',
      notes: [],
      available: [{ sourceIndex: 0, status: 'included' }],
    });
  });

  it('fails when nothing is left to import', () => {
    expect(reviewJournalImport(ok([unit('two words', null)]))).toEqual({
      kind: 'failed',
      format: 'rosebud_markdown',
      reason: 'nothing_importable',
      notes: [{ code: 'entry_too_short', count: 1 }],
      available: [],
    });
  });
});

describe('reviewJournalImport — entries the person leaves out', () => {
  it('drops them before the caps and does not count them as partial', () => {
    const review = reviewJournalImport(ok([unit(`${WORDS} keep`, null), unit(`${WORDS} skip`, null)]), { leftOut: new Set([1]) });
    if (review.kind !== 'ready') throw new Error('expected ready');
    expect(review.payload.map((p) => p.text)).toEqual([`${WORDS} keep`]);
    expect(review.leftOutCount).toBe(1);
    expect(review.partial).toBe(false);
    expect(review.available.map((e) => [e.sourceIndex, e.status])).toEqual([
      [0, 'included'],
      [1, 'left_out'],
    ]);
    expect(review.entries[0]).toEqual({
      sourceIndex: 0,
      text: `${WORDS} keep`,
      occurredAt: null,
      warnings: [],
      status: 'included',
    });
  });

  it('fails with nothing_importable when every entry is left out, keeping the list to put one back', () => {
    const review = reviewJournalImport(ok([unit(WORDS, null)]), { leftOut: new Set([0]) });
    expect(review).toMatchObject({ kind: 'failed', reason: 'nothing_selected', available: [{ sourceIndex: 0, status: 'left_out' }] });
  });
});

describe('reviewJournalImport — the fixtures end to end', () => {
  it('reviews a real parse of each format', () => {
    for (const [name, format] of [
      ['dayone-journal.json', 'dayone_json'],
      ['reflection-export.csv', 'reflection_csv'],
      ['rosebud-export.md', 'rosebud_markdown'],
    ] as const) {
      const review = reviewJournalImport(parseJournalExport({ format, content: fixture(name) }, OPTIONS));
      expect(review.format).toBe(format);
      expect(['ready', 'failed']).toContain(review.kind);
    }
  });
});

// goodparts-bs5 (PERF-11): each row's number came from included.indexOf(entry), O(n^2) per render.
describe('includedNumbers', () => {
  const row = (sourceIndex: number, status: ReviewedEntry['status']): ReviewedEntry => ({ sourceIndex, text: `Synthetic ${sourceIndex}`, occurredAt: null, warnings: [], status });

  it('numbers the included entries in list order, keyed by source index', () => {
    const numbers = includedNumbers([row(4, 'included'), row(2, 'left_out'), row(7, 'included'), row(1, 'over_limit'), row(3, 'included')]);
    expect([...numbers]).toEqual([[4, 1], [7, 2], [3, 3]]);
    expect(numbers.get(2)).toBeUndefined();
  });

  it('is empty for no entries', () => {
    expect(includedNumbers([]).size).toBe(0);
  });
});
