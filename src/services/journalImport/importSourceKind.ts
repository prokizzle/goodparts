// Which `import_entries` class a picked or pasted journal goes in as (GOO-780, decision 017).

import type { JournalExportFormat } from './journalImportTypes';

/** Every class `import_entries` accepts (backend 20260929000001). */
export type ImportSourceKind = 'chatgpt' | 'text' | 'file' | 'journal_export';

/**
 * A journal's history: suggest-only on the worker (decision 020), so no part is written until the
 * person confirms one. Never `file`, which now means a single-author file that is not a journal; a
 * journal sent as `file` is not refused, it is silently filed as a generic seed and writes parts.
 */
export const JOURNAL_EXPORT_SOURCE_KIND = 'journal_export' satisfies ImportSourceKind;

// A record, not a default: a format added to the union fails typecheck until it is classed here.
const KIND_BY_FORMAT: Readonly<Record<JournalExportFormat, typeof JOURNAL_EXPORT_SOURCE_KIND>> = {
  dayone_json: JOURNAL_EXPORT_SOURCE_KIND,
  reflection_csv: JOURNAL_EXPORT_SOURCE_KIND,
  rosebud_markdown: JOURNAL_EXPORT_SOURCE_KIND,
};

export function importSourceKindFor(format: JournalExportFormat): typeof JOURNAL_EXPORT_SOURCE_KIND {
  return KIND_BY_FORMAT[format];
}
