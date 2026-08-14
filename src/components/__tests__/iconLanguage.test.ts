import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

// GOO-447 (AC 1): one icon language, routed through GoodPartsIcon. This scan
// bans pictographic Unicode (arrows, geometric shapes, misc symbols, dingbats,
// the minus sign used as a glyph) from rendered source — those characters
// resolve through platform font fallback and change shape between iOS,
// Android and OS versions. Prose punctuation (middle dot, ellipsis, dashes,
// curly quotes) stays legal; comment lines are skipped (documentation may
// name a glyph it replaced).

const ROOTS = ['src', 'app'];

const PICTOGRAPH = /[←-⇿−•■-◿☀-⛿✀-➿⨀-⫿⬀-⯿⌀-⏿]/;

function tsxFilesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      return name === '__tests__' || name === 'node_modules' ? [] : tsxFilesUnder(full);
    }
    return full.endsWith('.tsx') || full.endsWith('.ts') ? [full] : [];
  });
}

it('no raw pictograph characters in rendered source (GOO-447)', () => {
  const offenders: string[] = [];
  for (const root of ROOTS) {
    for (const file of tsxFilesUnder(root)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, i) => {
        const trimmed = line.trim();
        if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*') || trimmed.startsWith('*/')) return;
        const m = PICTOGRAPH.exec(line);
        if (m) offenders.push(`${file}:${i + 1} (${m[0]})`);
      });
    }
  }
  expect(offenders).toEqual([]);
});
