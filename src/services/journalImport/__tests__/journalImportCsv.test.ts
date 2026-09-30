import { parseCsv } from '../journalImportCsv';

describe('parseCsv', () => {
  it('splits rows on LF, CRLF and CR and skips blank lines', () => {
    expect(parseCsv('a,b\r\n1,2\n\n3,4\r5,6')).toEqual({
      rows: [
        ['a', 'b'],
        ['1', '2'],
        ['3', '4'],
        ['5', '6'],
      ],
      truncated: false,
    });
  });

  it('keeps commas, newlines and doubled quotes inside quoted fields', () => {
    expect(parseCsv('text\n"one, two\nthree ""quoted"""\n').rows).toEqual([
      ['text'],
      ['one, two\nthree "quoted"'],
    ]);
  });

  it('keeps empty trailing and quoted-empty fields', () => {
    expect(parseCsv('a,b\n1,\n"",x').rows).toEqual([
      ['a', 'b'],
      ['1', ''],
      ['', 'x'],
    ]);
  });

  it('keeps stray characters after a closing quote', () => {
    expect(parseCsv('"a"b,c').rows).toEqual([['ab', 'c']]);
  });

  it('keeps a quote inside an unquoted field literally', () => {
    expect(parseCsv('I am 5" tall,2025-01-01\nsecond,row\n')).toEqual({
      rows: [
        ['I am 5" tall', '2025-01-01'],
        ['second', 'row'],
      ],
      truncated: false,
    });
  });

  it('drops a final row cut off inside a quoted field and reports truncation', () => {
    expect(parseCsv('a,b\n1,2\n"cut off')).toEqual({ rows: [['a', 'b'], ['1', '2']], truncated: true });
  });

  it('returns no rows for empty input', () => {
    expect(parseCsv('')).toEqual({ rows: [], truncated: false });
  });
});
