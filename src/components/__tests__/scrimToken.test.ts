import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

// GOO-442 (AC 2): one scrim treatment, themed, shared by all modal surfaces.
// The bug was two hardcoded rgba(0,0,0,0.45) backdrops — 3.69:1 panel
// separation in light but ~1.1:1 in dark, where a 45% black scrim barely
// reads over a near-black canvas. Backdrops must come from colors.scrim, so
// any new hardcoded black scrim fails here with its location.

const ROOTS = ['src', 'app'];

function sourceFilesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      return name === '__tests__' || name === 'node_modules' ? [] : sourceFilesUnder(full);
    }
    return full.endsWith('.ts') || full.endsWith('.tsx') ? [full] : [];
  });
}

it('no hardcoded black scrim — backdrops go through colors.scrim (GOO-442)', () => {
  const offenders: string[] = [];
  for (const root of ROOTS) {
    for (const file of sourceFilesUnder(root)) {
      if (file.endsWith(join('design-tokens', 'colors.ts'))) continue; // the token itself
      const source = readFileSync(file, 'utf8');
      const scrim = /rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\.[0-9]+\s*\)/g;
      for (let m = scrim.exec(source); m !== null; m = scrim.exec(source)) {
        const line = source.slice(0, m.index).split('\n').length;
        offenders.push(`${file}:${line}`);
      }
    }
  }
  expect(offenders).toEqual([]);
});
