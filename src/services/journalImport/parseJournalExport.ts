// Journal-refugee import (GOO-781): one entry point from a picked export file to the seed entry
// units the Day-Zero review step shows. Pure: bytes or text in, no network or file I/O.

import { parseDayOneJson } from './dayOneJsonParser';
import type { DateContext } from './journalImportDates';
import { decodeExportContent } from './journalImportText';
import type {
  FormatParseOutcome,
  JournalExportFormat,
  JournalExportInput,
  JournalParseOptions,
  JournalParseResult,
} from './journalImportTypes';
import { parseReflectionCsv } from './reflectionCsvParser';
import { parseRosebudMarkdown } from './rosebudMarkdownParser';

// Real offsets run from UTC-12:00 to UTC+14:00.
const MAX_OFFSET_MINUTES = 14 * 60;

const PARSERS: Readonly<Record<JournalExportFormat, (text: string, ctx: DateContext) => FormatParseOutcome>> = {
  dayone_json: parseDayOneJson,
  reflection_csv: parseReflectionCsv,
  rosebud_markdown: parseRosebudMarkdown,
};

function assertOptions(options: JournalParseOptions): void {
  if (!Number.isFinite(options.nowMs)) throw new RangeError('nowMs must be a finite epoch time');
  if (!Number.isInteger(options.utcOffsetMinutes) || Math.abs(options.utcOffsetMinutes) > MAX_OFFSET_MINUTES) {
    throw new RangeError('utcOffsetMinutes must be a whole number of minutes within ±14 hours');
  }
}

function failed(format: JournalExportFormat, code: 'empty_input' | 'undecodable' | 'unsupported_format', message: string): JournalParseResult {
  return { ok: false, format, failure: { code, message }, warnings: [] };
}

/**
 * Parse one exported journal file. Success always holds at least one entry: an export that
 * yields none fails with `no_entries`, keeping the warnings that say why each was skipped.
 * Throws RangeError only for invalid `options`, which is a caller bug, not a bad file.
 */
export function parseJournalExport(input: JournalExportInput, options: JournalParseOptions): JournalParseResult {
  assertOptions(options);
  const { format } = input;
  const parser = Object.prototype.hasOwnProperty.call(PARSERS, format) ? PARSERS[format] : undefined;
  if (parser === undefined) return failed(format, 'unsupported_format', `Unsupported export format: ${String(format)}`);

  const text = decodeExportContent(input.content);
  if (text === null) return failed(format, 'undecodable', 'The file is not UTF-8 text.');
  if (text.trim() === '') return failed(format, 'empty_input', 'The file is empty.');

  const outcome = parser(text, options);
  if (!outcome.ok) return { ok: false, format, failure: outcome.failure, warnings: outcome.warnings };
  if (outcome.entries.length === 0) {
    return {
      ok: false,
      format,
      failure: { code: 'no_entries', message: 'No journal entries with text were found in this file.' },
      warnings: outcome.warnings,
    };
  }
  return { ok: true, format, entries: outcome.entries, warnings: outcome.warnings };
}
