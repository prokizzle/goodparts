import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * Where `HomePromptOptionsProvider` is mounted, asserted against the route tree itself (GOO-725),
 * as recordingProviderMount.test.ts does for RecordingProvider and for the same reason: the
 * screens' own tests wrap them in the provider, so none of them can see a mount that is missing
 * or doubled.
 *
 * Both halves matter. Home is under `(tabs)` and the prompt detail screen is a root-level
 * Stack.Screen, so a provider below the root would not reach `prompt`, and every open of it would
 * throw. A second mount would give the two screens separate options again, each with its own
 * onboarding read and clock, which is the bug the provider exists to remove.
 */

const APP_DIR = join(__dirname, '../../app');
const MOUNT = '<HomePromptOptionsProvider>';

function layoutFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return layoutFiles(path);
    return name === '_layout.tsx' ? [path] : [];
  });
}

const layouts = layoutFiles(APP_DIR).map((path) => ({
  relative: path.slice(path.indexOf('/app/') + 1),
  source: readFileSync(path, 'utf8'),
}));

describe('HomePromptOptionsProvider mount point', () => {
  it('finds the route tree at all', () => {
    expect(layouts.length).toBeGreaterThan(1);
    expect(layouts.map((l) => l.relative)).toContain('app/_layout.tsx');
  });

  it('is mounted once, in the ROOT layout, around the stack that holds home and the prompt screen', () => {
    expect(layouts.filter((l) => l.source.includes(MOUNT)).map((l) => l.relative)).toEqual(['app/_layout.tsx']);
    const root = layouts.find((l) => l.relative === 'app/_layout.tsx')!.source;
    const open = root.indexOf(MOUNT);
    const close = root.indexOf('</HomePromptOptionsProvider>');
    expect(open).toBeLessThan(root.indexOf('<Stack.Screen name="(tabs)" />'));
    expect(close).toBeGreaterThan(root.indexOf('name="prompt"'));
  });
});
