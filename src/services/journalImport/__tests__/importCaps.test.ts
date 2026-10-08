import { IMPORT_CAPS, codePointLength, renderedPayloadBytes, utf8ByteLength, wordCount } from '../importCaps';

describe('import caps (backend 20260929000001)', () => {
  it('mirrors the server limits', () => {
    expect(IMPORT_CAPS).toEqual({
      maxEntries: 50,
      minWords: 5,
      maxEntryChars: 20_000,
      maxImportChars: 200_000,
      maxPayloadBytes: 4_000_000,
    });
  });

  it('counts characters as the server does, by code point', () => {
    expect(codePointLength('abc')).toBe(3);
    expect(codePointLength('🌊🌊')).toBe(2);
    expect(codePointLength('')).toBe(0);
  });

  it('counts words as runs of non-space', () => {
    expect(wordCount('  one two\nthree\tfour  ')).toBe(4);
    expect(wordCount('   ')).toBe(0);
  });

  it('measures UTF-8 bytes', () => {
    expect(utf8ByteLength('a')).toBe(1);
    expect(utf8ByteLength('é')).toBe(2);
    expect(utf8ByteLength('€')).toBe(3);
    expect(utf8ByteLength('🌊')).toBe(4);
  });

  it('measures the payload as jsonb renders it: a space after every structural colon and comma', () => {
    const payload = [
      { text: 'a', occurred_at: null },
      { text: 'b', occurred_at: '2024-01-02T03:04:05.000Z' },
    ];
    const compact = JSON.stringify(payload).length;
    // Two keys per entry (two colons, one comma) and one comma between the two entries.
    expect(renderedPayloadBytes(payload)).toBe(compact + 2 * 3 + 1);
    expect(renderedPayloadBytes([])).toBe(2);
  });
});
