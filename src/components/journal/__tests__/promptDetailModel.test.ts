import { DETAIL_EXCERPT_CHARS, DETAIL_QUOTE_COUNT, detailQuotes, entryExcerpt } from '../promptDetailModel';

describe('detailQuotes', () => {
  it('keeps the newest non-empty quotes', () => {
    expect(
      detailQuotes([
        { quote: 'old', createdAt: '2026-01-01' },
        { quote: null, createdAt: '2026-03-01' },
        { quote: '  ', createdAt: '2026-03-02' },
        { quote: 'new', createdAt: '2026-04-01' },
      ]),
    ).toEqual(['new', 'old']);
    expect(DETAIL_QUOTE_COUNT).toBe(3);
  });

  it('keeps at most the count, trims each quote, and sorts an undated quote last', () => {
    const appearances = [
      { quote: ' undated ', createdAt: null },
      { quote: 'a', createdAt: '2026-01-01' },
      { quote: 'b', createdAt: '2026-02-01' },
      { quote: 'c', createdAt: '2026-03-01' },
      { quote: 'd', createdAt: '2026-04-01' },
    ];

    expect(detailQuotes(appearances)).toEqual(['d', 'c', 'b']);
    expect(detailQuotes(appearances, 10)).toEqual(['d', 'c', 'b', 'a', 'undated']);
  });

  it('sorts undated quotes after dated ones, in either input order', () => {
    const dated = { quote: 'dated', createdAt: '2026-01-01' };
    const undated = { quote: 'undated', createdAt: null };

    expect(detailQuotes([dated, undated])).toEqual(['dated', 'undated']);
    expect(detailQuotes([undated, dated])).toEqual(['dated', 'undated']);
  });

  it('does not reorder its input', () => {
    const appearances = [
      { quote: 'old', createdAt: '2026-01-01' },
      { quote: 'new', createdAt: '2026-04-01' },
    ];

    detailQuotes(appearances);

    expect(appearances.map((a) => a.quote)).toEqual(['old', 'new']);
  });
});

describe('entryExcerpt', () => {
  it('keeps a short transcript whole, trimmed', () => {
    expect(entryExcerpt('  I kept going over the meeting.  ')).toBe('I kept going over the meeting.');
  });

  it('cuts a long transcript to its first characters and marks the cut', () => {
    const long = 'a'.repeat(DETAIL_EXCERPT_CHARS + 50);

    expect(entryExcerpt(long)).toBe(`${'a'.repeat(DETAIL_EXCERPT_CHARS)}…`);
    expect(DETAIL_EXCERPT_CHARS).toBe(200);
  });

  it('is empty for a missing or blank transcript', () => {
    expect(entryExcerpt(undefined)).toBe('');
    expect(entryExcerpt('   ')).toBe('');
  });
});
