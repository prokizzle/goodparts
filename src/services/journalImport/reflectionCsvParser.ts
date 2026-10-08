// Reflection's CSV export (GOO-781).
//
// Reflection (reflection.app) exports to PDF, JSON or CSV. Its published CSV schema
// (reflectionapp/ai-journal-import-tools, docs/journal-csv-format.md and the Day One converter's
// sample output) is one entry per row with a header row:
//
//   text,type,date,platform,source_id,tags,created_at
//   "<p>Entry body…</p>",free write,2024-01-15T14:30:00Z,web,<id>,"tag1,tag2",1705331400
//
// Assumptions, each handled defensively:
//   - The export uses the same columns as the import schema. Headers are matched by name,
//     case-insensitively, with aliases, so a reordered or renamed column still reads.
//   - `text` may be HTML (<p>, <br />); flattened to plain text.
//   - `date` is ISO (date or date-time). When it is empty or unreadable, `created_at` (epoch
//     seconds) stands in.
//   - An optional `title` is the writer's own and leads the entry.
// Reflection's JSON export is not parsed here: its shape is unpublished.

import { parseCsv } from './journalImportCsv';
import { readOccurredAt, type DateContext, type DateReading } from './journalImportDates';
import { htmlToText, normalizeEntryText } from './journalImportText';
import {
  type FormatParseOutcome,
  type JournalParseWarning,
  type SeedEntryUnit,
  warning,
} from './journalImportTypes';

/** The header names a text column goes by; also how a pasted CSV is recognised. */
export const REFLECTION_TEXT_COLUMNS: readonly string[] = ['text', 'content', 'body', 'entry'];
const TITLE_COLUMNS = ['title'];
// In priority order: the entry's own date first, then when the row was created.
const DATE_COLUMNS = ['date', 'entry_date', 'created', 'created_at', 'createdat', 'creationdate', 'timestamp'];

function findColumns(header: readonly string[], names: readonly string[]): number[] {
  const lower = header.map((cell) => cell.trim().toLowerCase());
  return names.map((name) => lower.indexOf(name)).filter((index) => index !== -1);
}

/** The first date column that reads; otherwise the first non-blank one's warnings. */
function readRowDate(row: readonly string[], dateColumns: readonly number[], ctx: DateContext): DateReading {
  const readings = dateColumns
    .map((column) => row[column] as string)
    .filter((value) => value.trim() !== '')
    .map((value) => readOccurredAt(value, ctx));
  return (
    readings.find((reading) => reading.occurredAt !== null) ??
    readings[0] ?? { occurredAt: null, warnings: [] }
  );
}

export function parseReflectionCsv(text: string, ctx: DateContext): FormatParseOutcome {
  const { rows, truncated } = parseCsv(text);
  const tailWarnings = truncated
    ? [warning('truncated_tail_dropped', 'The file ends partway through a row; that row was left out.')]
    : [];
  const [header, ...dataRows] = rows;
  if (header === undefined) {
    return {
      ok: false,
      failure: { code: 'truncated', message: 'The CSV ends before its first full row.' },
      warnings: [],
    };
  }
  const [textColumn] = findColumns(header, REFLECTION_TEXT_COLUMNS);
  if (textColumn === undefined) {
    return {
      ok: false,
      failure: {
        code: 'unrecognized_structure',
        message: 'This CSV has no "text" column, so it does not look like a Reflection export.',
      },
      warnings: tailWarnings,
    };
  }
  const titleColumns = findColumns(header, TITLE_COLUMNS);
  const dateColumns = findColumns(header, DATE_COLUMNS);

  const entries: SeedEntryUnit[] = [];
  const warnings: JournalParseWarning[] = [];
  dataRows.forEach((row, index) => {
    const position = `Row ${index + 2}`;
    if (row.length !== header.length) {
      warnings.push(warning('entry_skipped_malformed', `${position} does not match the header's columns.`));
      return;
    }
    const title = titleColumns.map((column) => normalizeEntryText(row[column] as string)).find((t) => t !== '');
    const body = normalizeEntryText(htmlToText(row[textColumn] as string));
    if (body === '') {
      warnings.push(warning('entry_skipped_empty', `${position} has no text.`));
      return;
    }
    const date = readRowDate(row, dateColumns, ctx);
    entries.push({
      text: title === undefined ? body : `${title}\n\n${body}`,
      occurredAt: date.occurredAt,
      sourceFormat: 'reflection_csv',
      parseWarnings: date.warnings,
    });
  });
  return { ok: true, entries, warnings: [...warnings, ...tailWarnings] };
}
