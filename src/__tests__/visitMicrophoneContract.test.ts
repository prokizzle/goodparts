import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * A part Visit is written, never recorded (GOO-609), asserted against the Visit's own source, as
 * recordingProviderMount.test.ts asserts the provider's mount. The self-finding practice (GOO-706)
 * is written too, and held to the same rule, as is home's More ways sheet that opens it (GOO-977):
 * none of its entries records.
 *
 * The screen's tests mock the recording provider, so none of them could see a Visit file that
 * started asking for the microphone. Reflect, offered once a Visit is saved, only opens the record
 * sheet; the microphone is reached from there, and only when the user records.
 */

const APP_ROOT = join(__dirname, '../..');
const VISIT_COMPONENTS = join(APP_ROOT, 'src/components/visit');
const SELF_FINDING_COMPONENTS = join(APP_ROOT, 'src/components/selfFinding');
const MORE_WAYS_COMPONENTS = join(APP_ROOT, 'src/components/journal/moreWays');
// Identifiers, not calls: importing one is already a path to the microphone.
const FORBIDDEN = [/\busePermissions\b/, /\bMicrophoneAccess\b/, /\bbeginRecord\b/, /expo-audio/];

const sourcesIn = (dir: string) =>
  readdirSync(dir)
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(dir, name));

const files = [
  join(APP_ROOT, 'app/visit/[partId].tsx'),
  join(APP_ROOT, 'app/visit/_layout.tsx'),
  join(APP_ROOT, 'app/self-finding.tsx'),
  ...sourcesIn(VISIT_COMPONENTS),
  ...sourcesIn(SELF_FINDING_COMPONENTS),
  ...sourcesIn(MORE_WAYS_COMPONENTS),
].map((path) => ({ relative: path.slice(APP_ROOT.length + 1), source: readFileSync(path, 'utf8') }));

describe('the Visit, the self-finding practice and its home entry never reach the microphone', () => {
  it('finds the Visit and practice files at all', () => {
    // Guards the guard: a moved directory would pass every check below on an empty list.
    expect(files.map((f) => f.relative)).toEqual(
      expect.arrayContaining([
        'app/visit/[partId].tsx',
        'src/components/visit/VisitButton.tsx',
        'app/self-finding.tsx',
        'src/components/selfFinding/selfFindingCopy.ts',
        'src/components/journal/moreWays/MoreWaysToBegin.tsx',
        'src/components/journal/moreWays/moreWaysEntries.ts',
      ]),
    );
  });

  it('catches a path that is only imported, not called', () => {
    const imported = "import { beginRecord } from '../recording/RecordingProvider';";
    expect(FORBIDDEN.some((pattern) => pattern.test(imported))).toBe(true);
  });

  it.each(files.map((f) => [f.relative, f.source]))('%s names no microphone path', (_relative, source) => {
    for (const pattern of FORBIDDEN) expect(source).not.toMatch(pattern);
  });
});
