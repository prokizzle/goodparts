// From a picked file or pasted text to a parse the review step can show (GOO-784). Pure.

import { detectExportFormat } from './detectExportFormat';
import { decodeExportContent } from './journalImportText';
import type { JournalParseOptions, JournalParseResult } from './journalImportTypes';
import { parseJournalExport } from './parseJournalExport';

export interface ImportSource {
  /** The picked file's name; absent for pasted text. */
  readonly name?: string | null;
  readonly mimeType?: string | null;
  readonly content: string | Uint8Array;
}

export type PreparedImport =
  | { readonly kind: 'parsed'; readonly parse: JournalParseResult }
  | { readonly kind: 'archive' };

export function prepareJournalImport(source: ImportSource, options: JournalParseOptions): PreparedImport {
  // Undecodable bytes sniff as nothing, so the name decides; the parser then reports them.
  const text = decodeExportContent(source.content) ?? '';
  const detected = detectExportFormat({ name: source.name, mimeType: source.mimeType, text });
  if (!detected.ok) return { kind: 'archive' };
  return { kind: 'parsed', parse: parseJournalExport({ format: detected.format, content: source.content }, options) };
}
