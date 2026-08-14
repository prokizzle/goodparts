import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

// GOO-443 (AC 1): every looping animation checks Reduce Motion. The bug was
// WorkingIndicator — an unbounded pulse with no guard, running during
// processing, exactly when the user is waiting and looking at it. This scan
// requires any file that starts a loop (Animated.loop / withRepeat) to also
// reference a Reduce Motion source: the shared live hook, Reanimated's hook,
// the raw AccessibilityInfo check, or a reduceMotion prop threaded from a
// guarded parent (the constellation components). File-level on purpose — the
// guard's wiring differs per file, its presence must not.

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

it('every file that loops an animation references Reduce Motion (GOO-443)', () => {
  const unguarded: string[] = [];
  for (const root of ROOTS) {
    for (const file of sourceFilesUnder(root)) {
      const source = readFileSync(file, 'utf8');
      if (!/Animated\.loop\(|withRepeat\(/.test(source)) continue;
      if (!/useReduceMotionLive|useReducedMotion|isReduceMotionEnabled|reduceMotion/.test(source)) {
        unguarded.push(file);
      }
    }
  }
  expect(unguarded).toEqual([]);
});
