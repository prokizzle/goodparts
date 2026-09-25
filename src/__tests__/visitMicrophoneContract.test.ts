import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * A part Visit is written, never recorded (GOO-609), asserted against the Visit's own source, as
 * recordingProviderMount.test.ts asserts the provider's mount.
 *
 * The screen's tests mock the recording provider, so none of them could see a Visit file that
 * started asking for the microphone. Reflect, offered once a Visit is saved, only opens the record
 * sheet; the microphone is reached from there, and only when the user records.
 */

const APP_ROOT = join(__dirname, '../..');
const VISIT_COMPONENTS = join(APP_ROOT, 'src/components/visit');
// Identifiers, not calls: importing one is already a path to the microphone.
const FORBIDDEN = [/\busePermissions\b/, /\bMicrophoneAccess\b/, /\bbeginRecord\b/, /expo-audio/];

const files = [
  join(APP_ROOT, 'app/visit/[partId].tsx'),
  join(APP_ROOT, 'app/visit/_layout.tsx'),
  ...readdirSync(VISIT_COMPONENTS)
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(VISIT_COMPONENTS, name)),
].map((path) => ({ relative: path.slice(APP_ROOT.length + 1), source: readFileSync(path, 'utf8') }));

describe('the Visit never reaches the microphone', () => {
  it('finds the Visit files at all', () => {
    // Guards the guard: a moved directory would pass every check below on an empty list.
    expect(files.map((f) => f.relative)).toEqual(
      expect.arrayContaining(['app/visit/[partId].tsx', 'src/components/visit/VisitButton.tsx']),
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
