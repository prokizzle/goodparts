// A small, lenient RFC 4180 reader: quoted fields may hold commas, newlines and doubled quotes;
// a quote inside an unquoted field is kept as a literal character. It is
// written here rather than imported so the app's lockfile, and with it the Expo fingerprint,
// stays unchanged.

export interface CsvReadResult {
  readonly rows: readonly (readonly string[])[];
  /** The file ended inside a quoted field; that last, partial row is not in `rows`. */
  readonly truncated: boolean;
}

function isBlankRow(row: readonly string[]): boolean {
  return row.length === 1 && row[0] === '';
}

export function parseCsv(text: string): CsvReadResult {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let fieldWasQuoted = false;

  const endRow = () => {
    row.push(field);
    if (!(isBlankRow(row) && !fieldWasQuoted)) rows.push(row);
    row = [];
    field = '';
    fieldWasQuoted = false;
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') field += ch;
      else if (text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else quoted = false;
    } else if (ch === '"' && field === '' && !fieldWasQuoted) {
      // Only a quote that opens a field starts quoting. One mid-field ('5" tall') is literal,
      // so a stray quote cannot swallow the rest of the file into one field.
      quoted = true;
      fieldWasQuoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      fieldWasQuoted = false;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      endRow();
    } else field += ch;
  }

  if (quoted) return { rows, truncated: true };
  if (field !== '' || row.length > 0) endRow();
  return { rows, truncated: false };
}
