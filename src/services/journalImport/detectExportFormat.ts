// Which parser a picked file or pasted text goes to (GOO-784). The parsers take the format from
// the caller; this is that caller's guess, from the name, then the mime type, then the content.

import type { JournalExportFormat } from './journalImportTypes';
import { parseCsv } from './journalImportCsv';
import { REFLECTION_TEXT_COLUMNS } from './reflectionCsvParser';

export interface ExportToDetect {
  /** The picked file's name; absent for pasted text. */
  readonly name?: string | null;
  readonly mimeType?: string | null;
  /** The decoded content, for sniffing when the name and type say nothing. */
  readonly text: string;
}

export type FormatDetection =
  | { readonly ok: true; readonly format: JournalExportFormat }
  /** A zip: Day One exports one. The app does not unzip, so the person picks the JSON inside. */
  | { readonly ok: false; readonly reason: 'archive' };

const BY_EXTENSION: Readonly<Record<string, JournalExportFormat>> = {
  json: 'dayone_json',
  csv: 'reflection_csv',
  md: 'rosebud_markdown',
  markdown: 'rosebud_markdown',
  txt: 'rosebud_markdown',
};

const BY_MIME: Readonly<Record<string, JournalExportFormat>> = {
  'application/json': 'dayone_json',
  'text/csv': 'reflection_csv',
  'text/comma-separated-values': 'reflection_csv',
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

/**
 * How much of pasted or unnamed text is read to find its first CSV record. A header is a few dozen
 * characters; reading a prefix keeps a 16 MB paste from being parsed whole just to be sniffed.
 */
const HEADER_SNIFF_CHARS = 64 * 1024;

/**
 * A first record that is a CSV header naming a text column, which writing never is. The record is
 * read with the same RFC 4180 reader the CSV parser uses, so a quoted header ("Text", or a cell
 * holding a comma, a doubled quote or a newline) is read as the parser will read it.
 */
function looksLikeCsvHeader(text: string): boolean {
  const [header] = parseCsv(text.replace(/^\uFEFF/, '').slice(0, HEADER_SNIFF_CHARS)).rows;
  if (!header || header.length < 2) return false;
  return header.some((cell) => REFLECTION_TEXT_COLUMNS.includes(cell.trim().toLowerCase()));
}

function sniff(text: string): JournalExportFormat {
  const start = text.trimStart();
  if (start.startsWith('{') || start.startsWith('[')) return 'dayone_json';
  if (looksLikeCsvHeader(text)) return 'reflection_csv';
  // Rosebud's reader is the fallback for any writing: with no entry boundaries it keeps the whole
  // text as one undated entry, and says so.
  return 'rosebud_markdown';
}

export function detectExportFormat(input: ExportToDetect): FormatDetection {
  const extension = extensionOf(input.name ?? '');
  const mime = (input.mimeType ?? '').toLowerCase();
  if (extension === 'zip' || mime === 'application/zip') return { ok: false, reason: 'archive' };
  const format = BY_EXTENSION[extension] ?? BY_MIME[mime] ?? sniff(input.text);
  return { ok: true, format };
}
