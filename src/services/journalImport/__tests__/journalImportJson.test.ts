import { isTruncatedJson } from '../journalImportJson';

describe('isTruncatedJson', () => {
  it.each([
    ['inside a string value', '{"entries": [{"text": "Morning pag'],
    ['inside a key', '{"entries": [{"te'],
    ['after a key', '{"entries": [{"text"'],
    ['after a colon', '{"entries": [{"text": '],
    ['after a comma', '{"entries": [{"text": "a"}, '],
    ['on the backslash of an escape', '{"entries": [{"text": "again\\'],
    ['after a complete escaped backslash', '{"entries": [{"text": "a\\\\'],
    ['after an entry closes', '{"entries": [{"text": "a"}'],
  ])('reads a cut %s as truncated', (_where, text) => {
    expect(isTruncatedJson(text)).toBe(true);
  });

  it.each([
    ['a trailing comma before a closer', '{"entries": [ {"text": "a", } ]'],
    ['a mismatched closer', '{"entries": [}'],
    ['balanced but invalid JSON', 'not json at all'],
    ['an extra closer', '{"entries": []}}'],
  ])('reads %s as malformed, not truncated', (_why, text) => {
    expect(isTruncatedJson(text)).toBe(false);
  });
});
