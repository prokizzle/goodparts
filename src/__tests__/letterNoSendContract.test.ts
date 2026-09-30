import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * An unsent letter is never sent (GOO-787, backend decision 019): no share sheet, no email, no text
 * message, no link out. Asserted against the flow's own source, as visitMicrophoneContract.test.ts
 * asserts the Visit's, because the screen's tests mock the platform and could not see a letter file
 * that started reaching for one. This is the automated form of the issue's UI audit.
 *
 * The words are held by letterCopy.test.ts. Entry detail shows a letter through ContentMenu with
 * `shareable={false}`, held by EntryDetailScreen.test.tsx and ContentMenu.test.tsx.
 */

const APP_ROOT = join(__dirname, '../..');
const LETTER_COMPONENTS = join(APP_ROOT, 'src/components/letter');
// Identifiers and schemes, not calls: importing one is already a way out.
const FORBIDDEN = [
  /\bShare\b/,
  /\bContentMenu\b/,
  /\bLinking\b/,
  /mailto:/,
  /\bsms:/,
  /expo-sharing/,
  /expo-mail-composer/,
  /expo-sms/,
  /expo-linking/,
  /openExternalLink/,
];

const sourcesIn = (dir: string) =>
  readdirSync(dir)
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(dir, name));

const files = [join(APP_ROOT, 'app/letter.tsx'), ...sourcesIn(LETTER_COMPONENTS)].map((path) => ({
  relative: path.slice(APP_ROOT.length + 1),
  source: readFileSync(path, 'utf8'),
}));

describe('the unsent-letter flow never sends', () => {
  it('finds the letter files at all', () => {
    // Guards the guard: a moved directory would pass every check below on an empty list.
    expect(files.map((f) => f.relative)).toEqual(
      expect.arrayContaining([
        'app/letter.tsx',
        'src/components/letter/LetterComposer.tsx',
        'src/components/letter/LetterDonePanel.tsx',
        'src/components/letter/LetterTag.tsx',
        'src/components/letter/RecentLetters.tsx',
        'src/components/letter/letterCopy.ts',
      ]),
    );
  });

  it('catches a way out that is only imported, not called', () => {
    const imported = "import { Share } from 'react-native';";
    expect(FORBIDDEN.some((pattern) => pattern.test(imported))).toBe(true);
  });

  it.each(files.map((f) => [f.relative, f.source]))('%s names no way to send a letter', (_relative, source) => {
    for (const pattern of FORBIDDEN) expect(source).not.toMatch(pattern);
  });
});
