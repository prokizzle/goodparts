// The Day-Zero review step (GOO-784, GOO-621; decision 017's open question): what a parse would
// send, before anything is sent. Pure: a parse result in, a preview out.
//
// Two promises shape it. It never claims success on a failed or partial parse: a failure stays a
// failure, and anything left out (by the parser or by a cap) is counted and named. And a confirmed
// import is never refused: every server cap is applied here first, so what the preview shows is
// exactly what `import_entries` receives.

import {
  IMPORT_CAPS,
  codePointLength,
  renderedPayloadBytes,
  wordCount,
  type ImportCaps,
  type ImportEntryPayload,
} from './importCaps';
import { JOURNAL_EXPORT_SOURCE_KIND, importSourceKindFor } from './importSourceKind';
import { withoutUnsendableChars } from './journalImportText';
import type {
  JournalExportFormat,
  JournalParseFailureCode,
  JournalParseResult,
  JournalParseWarning,
  JournalParseWarningCode,
} from './journalImportTypes';

export type ImportNoteCode =
  | JournalParseWarningCode
  | 'entry_too_short'
  | 'entry_too_long'
  | 'over_entry_limit'
  | 'over_import_size'
  /** NUL or unpaired surrogate characters removed: the server refuses them on every retry. */
  | 'control_chars_removed';

/** Something the person should know before confirming, and how many entries it touched. */
export interface ImportNote {
  readonly code: ImportNoteCode;
  readonly count: number;
}

export type ReviewedEntryStatus = 'included' | 'left_out' | 'over_limit';

export interface ReviewedEntry {
  /** The entry's position in the parse result: a stable key across re-reviews. */
  readonly sourceIndex: number;
  readonly text: string;
  readonly occurredAt: string | null;
  readonly warnings: readonly JournalParseWarning[];
  /** Sent; left out by the person; or left out by the entry or size limit. */
  readonly status: ReviewedEntryStatus;
}

export interface ImportReviewReady {
  readonly kind: 'ready';
  readonly format: JournalExportFormat;
  readonly sourceKind: typeof JOURNAL_EXPORT_SOURCE_KIND;
  /** What is sent, oldest writing first and undated last: the order the server ranks them in. */
  readonly entries: readonly ReviewedEntry[];
  /** Every entry that could be sent, in the same order, with its status. */
  readonly available: readonly ReviewedEntry[];
  readonly payload: readonly ImportEntryPayload[];
  readonly count: number;
  readonly dateRange: { readonly earliest: string; readonly latest: string } | null;
  readonly undatedCount: number;
  readonly leftOutCount: number;
  readonly notes: readonly ImportNote[];
  /** The file held writing that will not be sent, for a reason other than the person's choice. */
  readonly partial: boolean;
}

export type ImportReviewFailureReason =
  | JournalParseFailureCode
  /** Every entry fell under a per-entry cap. */
  | 'nothing_importable'
  /** The person left every entry out. */
  | 'nothing_selected'
  /** The payload would exceed the server's byte cap. */
  | 'payload_too_large';

export interface ImportReviewFailed {
  readonly kind: 'failed';
  readonly format: JournalExportFormat;
  readonly reason: ImportReviewFailureReason;
  readonly notes: readonly ImportNote[];
  /** The entries the person could still choose among (empty when the parse itself failed). */
  readonly available: readonly ReviewedEntry[];
}

export type ImportReview = ImportReviewReady | ImportReviewFailed;

export interface ReviewOptions {
  readonly caps?: ImportCaps;
  /** `sourceIndex`es the person chose to leave out. */
  readonly leftOut?: ReadonlySet<number>;
}

// Result-level warnings: each is writing in the file that will not be sent.
const PARTIAL_CODES: ReadonlySet<ImportNoteCode> = new Set<ImportNoteCode>([
  'entry_skipped_empty',
  'entry_skipped_malformed',
  'truncated_tail_dropped',
  'entry_too_short',
  'entry_too_long',
  'over_entry_limit',
  'over_import_size',
]);

function tally(codes: readonly ImportNoteCode[]): ImportNote[] {
  const counts = new Map<ImportNoteCode, number>();
  for (const code of codes) counts.set(code, (counts.get(code) ?? 0) + 1);
  return [...counts].map(([code, count]) => ({ code, count }));
}

/** Oldest first, undated last, file order breaking ties: the server's rank. */
function chronological(a: ReviewedEntry, b: ReviewedEntry): number {
  if (a.occurredAt === b.occurredAt) return a.sourceIndex - b.sourceIndex;
  if (a.occurredAt === null) return 1;
  if (b.occurredAt === null) return -1;
  return a.occurredAt < b.occurredAt ? -1 : 1;
}

/** Newest dated first, then undated: what is kept when there is more than the caps allow. */
function byRecency(a: ReviewedEntry, b: ReviewedEntry): number {
  if (a.occurredAt !== null && b.occurredAt !== null && a.occurredAt !== b.occurredAt) {
    return Date.parse(b.occurredAt) - Date.parse(a.occurredAt);
  }
  return chronological(a, b);
}

/** Applies the entry and size caps newest first; returns the indexes that fit and the notes. */
function fitToCaps(chosen: readonly ReviewedEntry[], caps: ImportCaps): { kept: Set<number>; notes: ImportNoteCode[] } {
  const kept = new Set<number>();
  const notes: ImportNoteCode[] = [];
  let chars = 0;
  let full = false;
  for (const entry of [...chosen].sort(byRecency)) {
    if (kept.size >= caps.maxEntries) {
      notes.push('over_entry_limit');
      continue;
    }
    const length = codePointLength(entry.text);
    if (full || chars + length > caps.maxImportChars) {
      full = true;
      notes.push('over_import_size');
      continue;
    }
    chars += length;
    kept.add(entry.sourceIndex);
  }
  return { kept, notes };
}

export function reviewJournalImport(result: JournalParseResult, options: ReviewOptions = {}): ImportReview {
  const caps = options.caps ?? IMPORT_CAPS;
  const leftOut = options.leftOut ?? new Set<number>();
  const resultCodes = result.warnings.map((w) => w.code);
  if (!result.ok) {
    return { kind: 'failed', format: result.format, reason: result.failure.code, notes: tally(resultCodes), available: [] };
  }

  const capCodes: ImportNoteCode[] = [];
  const candidates: ReviewedEntry[] = [];
  const cleaned = new Set<number>();
  result.entries.forEach((unit, sourceIndex) => {
    const sendable = withoutUnsendableChars(unit.text);
    const text = sendable.removed ? sendable.text.trim() : unit.text;
    if (wordCount(text) < caps.minWords) capCodes.push('entry_too_short');
    else if (codePointLength(text) > caps.maxEntryChars) capCodes.push('entry_too_long');
    else {
      if (sendable.removed) cleaned.add(sourceIndex);
      const status = leftOut.has(sourceIndex) ? 'left_out' : 'included';
      candidates.push({ sourceIndex, text, occurredAt: unit.occurredAt, warnings: unit.parseWarnings, status });
    }
  });
  candidates.sort(chronological);

  const fit = fitToCaps(candidates.filter((e) => e.status === 'included'), caps);
  const available = candidates.map((e) =>
    e.status === 'included' && !fit.kept.has(e.sourceIndex) ? { ...e, status: 'over_limit' as const } : e,
  );
  const entries = available.filter((e) => e.status === 'included');
  const entryCodes: ImportNoteCode[] = entries.flatMap((e) => [
    ...e.warnings.map((w) => w.code),
    ...(cleaned.has(e.sourceIndex) ? ['control_chars_removed' as const] : []),
  ]);
  const notes = tally([...resultCodes, ...capCodes, ...fit.notes, ...entryCodes]);

  if (candidates.length === 0) return { kind: 'failed', format: result.format, reason: 'nothing_importable', notes, available };
  if (entries.length === 0) return { kind: 'failed', format: result.format, reason: 'nothing_selected', notes, available };

  const payload = entries.map((e) => ({ text: e.text, occurred_at: e.occurredAt }));
  if (renderedPayloadBytes(payload) > caps.maxPayloadBytes) {
    return { kind: 'failed', format: result.format, reason: 'payload_too_large', notes, available };
  }

  const dated = entries.map((e) => e.occurredAt).filter((d): d is string => d !== null);
  return {
    kind: 'ready',
    format: result.format,
    sourceKind: importSourceKindFor(result.format),
    entries,
    available,
    payload,
    count: entries.length,
    dateRange: dated.length > 0 ? { earliest: dated[0], latest: dated[dated.length - 1] } : null,
    undatedCount: entries.length - dated.length,
    leftOutCount: available.filter((e) => e.status === 'left_out').length,
    notes,
    partial: notes.some((note) => PARTIAL_CODES.has(note.code)),
  };
}

/**
 * Each included entry's 1-based number in the review list, keyed by source index; left-out and
 * over-limit entries have none. One pass, where the rows used to call indexOf each (goodparts-bs5).
 */
export function includedNumbers(available: readonly ReviewedEntry[]): ReadonlyMap<number, number> {
  const numbers = new Map<number, number>();
  for (const entry of available) {
    if (entry.status === 'included') numbers.set(entry.sourceIndex, numbers.size + 1);
  }
  return numbers;
}
