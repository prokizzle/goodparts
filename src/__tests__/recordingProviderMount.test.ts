import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

/**
 * Where `RecordingProvider` is mounted, asserted against the route tree itself (GOO-394).
 *
 * This exists because the suite could not see the bug it is named for. `ReflectButton`
 * calls `useRecording()`, GOO-388 put it on part, mention and entry detail — and those are
 * root-level `Stack.Screen`s, siblings of `(tabs)`, while the provider was mounted inside
 * the tabs layout. Every one of those screens threw on open. Typecheck passed, 1382 tests
 * passed, and the component's own RTL test passed because it mocks the provider.
 *
 * Nothing short of running the app catches a provider that is missing from a subtree, so
 * this asserts the shape of the tree instead: read the layout files, and check the two
 * properties that make the mount correct.
 *
 * Following `expoConfigContract.test.ts`, which reads app.json for the same reason — a
 * contract no unit test can otherwise reach is still worth failing CI over.
 */

const APP_DIR = join(__dirname, '../../app');
const MOUNT = '<RecordingProvider>';

function layoutFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return layoutFiles(path);
    return name === '_layout.tsx' ? [path] : [];
  });
}

const layouts = layoutFiles(APP_DIR).map((path) => ({
  path,
  relative: path.slice(path.indexOf('/app/') + 1),
  source: readFileSync(path, 'utf8'),
}));

const mounting = layouts.filter((l) => l.source.includes(MOUNT));

describe('RecordingProvider mount point', () => {
  it('finds the route tree at all', () => {
    // Guards the guard: if the app directory ever moves, every assertion below would pass
    // vacuously on an empty list.
    expect(layouts.length).toBeGreaterThan(1);
    expect(layouts.map((l) => l.relative)).toContain('app/_layout.tsx');
  });

  /**
   * The bug. `entry`, `part` and `mention` are declared as root-level Stack.Screens, so a
   * provider mounted anywhere below the root cannot reach them.
   */
  it('is mounted in the ROOT layout, so every route is inside it', () => {
    const root = layouts.find((l) => l.relative === 'app/_layout.tsx');
    expect(root?.source).toContain(MOUNT);
  });

  /**
   * The opposite failure, and the more damaging one. RecordingProvider owns the single
   * `useRecordingFlow`, whose background-transcription callbacks are registered ONCE at
   * module level — its own doc comment says there must be exactly one instance. Two mounts
   * would have the second silently overwrite the first's callbacks, so a finished take
   * would be handed to a provider that is not the one showing the UI.
   */
  it('is mounted exactly once across the whole route tree', () => {
    expect(mounting.map((l) => l.relative)).toEqual(['app/_layout.tsx']);
  });
});
