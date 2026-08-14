import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

// GOO-444 (AC 1): every interactive element carries a role. RN announces
// "button" only when told — 47 touchables were silent about being activatable
// at all. This scan walks the real source so a new bare <TouchableOpacity>
// fails CI with its location. (Pressable is not scanned: role-less Pressables
// are legitimate as scrims, tap-swallowers, and reach-only wrappers — those
// carry accessible={false} instead, which a tag-level scan cannot adjudicate.)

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

it('every <TouchableOpacity> declares accessibilityRole (GOO-444)', () => {
  const bare: string[] = [];
  for (const root of ROOTS) {
    for (const file of tsxFilesUnder(root)) {
      const source = readFileSync(file, 'utf8');
      const open = /<TouchableOpacity\b/g;
      for (let m = open.exec(source); m !== null; m = open.exec(source)) {
        const tag = source.slice(m.index, tagEnd(source, m.index) + 1);
        if (!tag.includes('accessibilityRole')) {
          const line = source.slice(0, m.index).split('\n').length;
          bare.push(`${file}:${line}`);
        }
      }
    }
  }
  expect(bare).toEqual([]);
});
