import { decodeExportContent, htmlToText, normalizeEntryText, withoutUnsendableChars } from '../journalImportText';

describe('decodeExportContent', () => {
  it('strips a byte-order mark from strings and bytes', () => {
    expect(decodeExportContent('﻿hello')).toBe('hello');
    expect(decodeExportContent(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69]))).toBe('hi');
  });

  it('decodes UTF-8 bytes', () => {
    expect(decodeExportContent(new Uint8Array([0xe2, 0x80, 0x94]))).toBe('—');
  });

  it('returns null for bytes that are not UTF-8, such as a cut-off multi-byte character', () => {
    expect(decodeExportContent(new Uint8Array([0x68, 0xe2, 0x80]))).toBeNull();
  });
});

describe('normalizeEntryText', () => {
  it('unifies newlines, trims line ends and collapses blank runs', () => {
    expect(normalizeEntryText('  a  \r\nb\r\r\n\n\n\nc \n')).toBe('a\nb\n\nc');
  });
});

describe('htmlToText', () => {
  it('leaves text without tags untouched', () => {
    expect(htmlToText('a &amp; b')).toBe('a &amp; b');
  });

  it('turns block tags into line breaks and decodes entities', () => {
    expect(
      htmlToText(
        '<h2>Title</h2><div>a&nbsp;&amp;&lt;&gt;&quot;&#39;&apos;</div><ul><li>one</li><li>two</li></ul><p>&#8212;&#x2014;&bogus;</p>',
      ),
    ).toBe('Title\na &<>"\'\'\n- one\n- two\n——&bogus;');
  });

  it('keeps numeric entities that name no character as written instead of throwing', () => {
    expect(htmlToText('<p>hi &#99999999; &#x110000; &#xD800; &#55296; there</p>')).toBe(
      'hi &#99999999; &#x110000; &#xD800; &#55296; there',
    );
  });
});

describe('withoutUnsendableChars', () => {
  it('removes NUL and unpaired surrogates, and keeps a well-formed pair', () => {
    expect(withoutUnsendableChars('a\u0000b\uD800c\uDC00d 😀')).toEqual({ text: 'abcd 😀', removed: true });
  });

  it('leaves clean text alone', () => {
    expect(withoutUnsendableChars('a quiet synthetic walk 😀')).toEqual({ text: 'a quiet synthetic walk 😀', removed: false });
  });
});
