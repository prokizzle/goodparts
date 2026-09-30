// Telling a JSON export that was cut off in transfer from one that was never valid (GOO-781).
// The two need different advice: copy the file again, or give up on it. JSON.parse's messages
// differ between engines (Hermes on device, V8 in tests), so this reads the text itself.

// What a cut can leave dangling after the last complete value: nothing, a key awaiting its
// value, or a colon awaiting its value.
const DANGLING_COMPLETIONS = ['', ':null', 'null'];

interface OpenState {
  /** Closers for the containers still open, innermost last; null if a closer did not match. */
  readonly closers: string[] | null;
  readonly inString: boolean;
  /** The text ends on the backslash that opens an escape inside a string. */
  readonly endsMidEscape: boolean;
}

function scanOpenState(text: string): OpenState {
  const closers: string[] = [];
  let inString = false;
  let endsMidEscape = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') {
        endsMidEscape = i === text.length - 1;
        i += 1;
      } else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '{') closers.push('}');
    else if (ch === '[') closers.push(']');
    else if ((ch === '}' || ch === ']') && closers.pop() !== ch) {
      return { closers: null, inString: false, endsMidEscape: false };
    }
  }
  return { closers, inString, endsMidEscape };
}

function parses(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * True when `text`, which failed to parse, is the start of some valid JSON: closing what it
 * left open makes it parse. A trailing comma or a stray bracket is malformed, not truncated.
 */
export function isTruncatedJson(text: string): boolean {
  const { closers, inString, endsMidEscape } = scanOpenState(text);
  if (closers === null || (closers.length === 0 && !inString)) return false;
  const body = inString
    ? `${endsMidEscape ? text.slice(0, -1) : text}"`
    : text.trimEnd().replace(/,$/, '');
  const tail = [...closers].reverse().join('');
  return DANGLING_COMPLETIONS.some((dangling) => parses(body + dangling + tail));
}
