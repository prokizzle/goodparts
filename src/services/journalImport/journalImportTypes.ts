// Journal-refugee import (GOO-781, parent GOO-740): the normalized shape every export parser
// produces, before the Day-Zero review step (GOO-621 / GOO-784) shows it and `import_entries`
// (backend decision 017) admits it.
//
// `sourceFormat` names the file format the unit was read from. It is not the backend's
// `entry_imports.source_kind` (`chatgpt` | `text` | `file` | `journal_export`): every format here is
// a journal's history and is admitted as `journal_export` (GOO-780; see importSourceKind.ts).

export type JournalExportFormat = 'dayone_json' | 'reflection_csv' | 'rosebud_markdown';

/**
 * Something the parser changed, assumed or dropped. Entry-level codes explain one unit; the
 * result-level codes explain units that never made it into the list.
 */
export type JournalParseWarningCode =
  // entry-level: the date
  | 'date_unparseable'
  | 'date_out_of_range'
  | 'time_assumed'
  | 'timezone_assumed'
  // entry-level: the text
  | 'media_removed'
  | 'assistant_turns_removed'
  | 'no_entry_boundaries'
  // result-level
  | 'entry_skipped_empty'
  | 'entry_skipped_malformed'
  | 'truncated_tail_dropped';

export interface JournalParseWarning {
  readonly code: JournalParseWarningCode;
  /** Plain-English detail for logs and the review step; never contains entry text. */
  readonly detail: string;
}

/** One piece of past writing, ready for the Day-Zero review step. */
export interface SeedEntryUnit {
  readonly text: string;
  /**
   * When the writing happened, as a UTC ISO-8601 timestamp (always with the `Z` offset the
   * import RPC requires), or null when the export does not say or the value was unusable.
   * Undated units are kept: the backend labels them "Imported" rather than inventing a date.
   */
  readonly occurredAt: string | null;
  readonly sourceFormat: JournalExportFormat;
  readonly parseWarnings: readonly JournalParseWarning[];
}

export type JournalParseFailureCode =
  | 'empty_input'
  | 'undecodable'
  | 'unsupported_format'
  | 'malformed'
  | 'truncated'
  | 'unrecognized_structure'
  | 'no_entries';

export interface JournalParseFailure {
  readonly code: JournalParseFailureCode;
  readonly message: string;
}

/**
 * Success always carries at least one entry. A parse that finds nothing is a failure
 * (`no_entries`), never `{ ok: true, entries: [] }`, so an unreadable export can never look like
 * an empty history.
 */
export type JournalParseResult =
  | {
      readonly ok: true;
      readonly format: JournalExportFormat;
      readonly entries: readonly SeedEntryUnit[];
      readonly warnings: readonly JournalParseWarning[];
    }
  | {
      readonly ok: false;
      readonly format: JournalExportFormat;
      readonly failure: JournalParseFailure;
      readonly warnings: readonly JournalParseWarning[];
    };

export interface JournalExportInput {
  readonly format: JournalExportFormat;
  /** The file as read from the picker: text, or raw bytes decoded here as UTF-8. */
  readonly content: string | Uint8Array;
}

export interface JournalParseOptions {
  /** Upper bound for `occurredAt`: the import RPC refuses writing dated after admission. */
  readonly nowMs: number;
  /**
   * The device's current UTC offset in minutes (east positive, i.e. `-new Date().getTimezoneOffset()`).
   * Used only for export values with no zone of their own. Passed in so parsing stays pure.
   * It is applied to every such value, whatever its date, so a zone-less time from the other
   * side of a DST change lands an hour off (flagged `timezone_assumed`); a late-night entry can
   * move to the neighbouring day. Date-only values sit at noon and keep their day.
   */
  readonly utcOffsetMinutes: number;
}

/** What each format parser hands back to `parseJournalExport` before the zero-entry check. */
export type FormatParseOutcome =
  | {
      readonly ok: true;
      readonly entries: readonly SeedEntryUnit[];
      readonly warnings: readonly JournalParseWarning[];
    }
  | {
      readonly ok: false;
      readonly failure: JournalParseFailure;
      readonly warnings: readonly JournalParseWarning[];
    };

export function warning(code: JournalParseWarningCode, detail: string): JournalParseWarning {
  return { code, detail };
}
