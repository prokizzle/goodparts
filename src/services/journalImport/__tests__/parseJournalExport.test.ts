import { parseJournalExport } from '../parseJournalExport';
import type { JournalExportFormat } from '../journalImportTypes';
import { OPTIONS, summarize } from './journalExportTestKit';

describe('parseJournalExport', () => {
  it.each<JournalExportFormat>(['dayone_json', 'reflection_csv', 'rosebud_markdown'])(
    'fails %s on empty or whitespace-only input rather than succeeding with nothing',
    (format) => {
      expect(summarize(parseJournalExport({ format, content: '' }, OPTIONS))).toEqual({
        ok: false,
        failure: 'empty_input',
        warnings: [],
      });
      expect(summarize(parseJournalExport({ format, content: ' \n\t ' }, OPTIONS)).ok).toBe(false);
    },
  );

  it('fails bytes that are not UTF-8', () => {
    const result = parseJournalExport(
      { format: 'rosebud_markdown', content: new Uint8Array([0x68, 0xe2, 0x80]) },
      OPTIONS,
    );
    expect(summarize(result)).toEqual({ ok: false, failure: 'undecodable', warnings: [] });
  });

  it('accepts UTF-8 bytes', () => {
    const bytes = new TextEncoder().encode('Just one thought, no dates.');
    const result = parseJournalExport({ format: 'rosebud_markdown', content: bytes }, OPTIONS);
    expect(result.ok).toBe(true);
  });

  it('fails a format it does not know', () => {
    const format = 'journey_zip' as unknown as JournalExportFormat;
    const result = parseJournalExport({ format, content: 'x' }, OPTIONS);
    expect(summarize(result)).toEqual({ ok: false, failure: 'unsupported_format', warnings: [] });
    expect(result.ok ? null : result.failure.message).toContain('journey_zip');
  });

  it.each([
    { nowMs: Number.NaN, utcOffsetMinutes: 0 },
    { nowMs: 0, utcOffsetMinutes: 1.5 },
    { nowMs: 0, utcOffsetMinutes: 900 },
  ])('throws on invalid options %p', (options) => {
    expect(() => parseJournalExport({ format: 'dayone_json', content: '{}' }, options)).toThrow(
      RangeError,
    );
  });

  it('fails as no_entries when every entry was skipped, keeping the reasons', () => {
    const content = JSON.stringify({ entries: [{ text: '' }, null] });
    expect(summarize(parseJournalExport({ format: 'dayone_json', content }, OPTIONS))).toEqual({
      ok: false,
      failure: 'no_entries',
      warnings: ['entry_skipped_empty', 'entry_skipped_malformed'],
    });
  });
});
