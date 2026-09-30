// Text plumbing shared by the export parsers: decoding picked bytes, normalizing whitespace,
// and flattening the HTML some exports (Reflection's CSV) store entry bodies as.

const BYTE_ORDER_MARK = '﻿';

/**
 * The export as text, or null when bytes are not valid UTF-8 (a binary file, another encoding,
 * or a file cut off mid-character). `fatal` makes that a refusal instead of silent U+FFFD
 * replacement characters in the user's writing.
 */
export function decodeExportContent(content: string | Uint8Array): string | null {
  let text: string;
  if (typeof content === 'string') {
    text = content;
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(content);
    } catch {
      return null;
    }
  }
  return text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text;
}

/** LF newlines, no trailing spaces on a line, at most one blank line in a row, trimmed. */
export function normalizeEntryText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const HTML_TAG = /<\/?[a-z][^>]*>/i;
const NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const MAX_CODE_POINT = 0x10ffff;
const SURROGATE_FIRST = 0xd800;
const SURROGATE_LAST = 0xdfff;

/** The character a numeric reference names, or null when it names none (too large, a surrogate). */
function codePointText(codePoint: number): string | null {
  if (codePoint > MAX_CODE_POINT) return null;
  if (codePoint >= SURROGATE_FIRST && codePoint <= SURROGATE_LAST) return null;
  return String.fromCodePoint(codePoint);
}

/** An entity's character. One that names no character is kept as written, never thrown on. */
function decodeEntity(entity: string, body: string): string {
  if (body.startsWith('#x') || body.startsWith('#X')) return codePointText(parseInt(body.slice(2), 16)) ?? entity;
  if (body.startsWith('#')) return codePointText(Number(body.slice(1))) ?? entity;
  return NAMED_ENTITIES[body.toLowerCase()] ?? entity;
}

/**
 * Plain text from an HTML fragment. Block ends and `<br>` become newlines and list items become
 * "- " lines; every other tag is dropped. Text with no tags is returned as it came, so a literal
 * "&amp;" someone typed is not rewritten.
 */
export function htmlToText(value: string): string {
  if (!HTML_TAG.test(value)) return value;
  const text = value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/(?:p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, decodeEntity);
  return normalizeEntryText(text);
}
