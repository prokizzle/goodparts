import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

// GOO-440 (AC 2): no touchable relies on React Native's library default.
// TouchableOpacity without an explicit activeOpacity falls through to 0.2 — a
// harsh flash nobody designed; 48 call sites did exactly that. This scan walks
// the real source so a new bare <TouchableOpacity> fails CI with its location.
// (Raw <Pressable> is not scannable this way — no feedback is legitimate for
// scrims and tap-swallowers — so its designed-state duty lives in review.)

const ROOTS = ['src', 'app'];

function tsxFilesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      return name === '__tests__' || name === 'node_modules' ? [] : tsxFilesUnder(full);
    }
    return full.endsWith('.tsx') ? [full] : [];
  });
}

/** End index of the JSX opening tag starting at `start` — brace-aware, so an
 *  inline arrow function's `=>` does not terminate the span early. */
function tagEnd(source: string, start: number): number {
  let depth = 0;
  for (let i = start; i < source.length; i += 1) {
    const c = source[i];
    if (c === '{') depth += 1;
    else if (c === '}') depth -= 1;
    else if (c === '>' && depth === 0 && source[i - 1] !== '=') return i;
  }
  throw new Error(`unterminated JSX tag at index ${start}`);
}

it('every <TouchableOpacity> declares activeOpacity (GOO-440)', () => {
  const bare: string[] = [];
  for (const root of ROOTS) {
    for (const file of tsxFilesUnder(root)) {
      const source = readFileSync(file, 'utf8');
      const open = /<TouchableOpacity\b/g;
      for (let m = open.exec(source); m !== null; m = open.exec(source)) {
        const tag = source.slice(m.index, tagEnd(source, m.index) + 1);
        if (!tag.includes('activeOpacity')) {
          const line = source.slice(0, m.index).split('\n').length;
          bare.push(`${file}:${line}`);
        }
      }
    }
  }
  expect(bare).toEqual([]);
});
