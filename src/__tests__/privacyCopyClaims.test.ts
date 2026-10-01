import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

/**
 * The app's privacy claims stay inside what the published policy says (GOO-868, GOO-878).
 *
 * GOO-666 finding E10: the training opt-out reaches our AssemblyAI account, not every use
 * AssemblyAI's terms allow, and EU is its processing endpoint while account metadata and logs
 * may be processed in the US. So the app says the account is opted out, or that we never use
 * the words to train AI, and names the EU endpoint rather than calling the provider EU-only.
 */

const ROOT = join(__dirname, '..', '..');
const SOURCE = /\.(ts|tsx)$/;

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : sources(path);
    return SOURCE.test(name) ? [path] : [];
  });
}

const OVERCLAIMS: readonly RegExp[] = [
  /never used to train/i,
  /never used for training/i,
  /permit (model )?training/i,
  /AssemblyAI \(EU\)/,
];

describe('in-app privacy claims', () => {
  const files = [...sources(join(ROOT, 'src')), ...sources(join(ROOT, 'app'))];

  it.each(OVERCLAIMS.map((pattern) => [String(pattern), pattern] as const))(
    'no shipped source claims %s',
    (_label, pattern) => {
      const hits = files.filter((file) => pattern.test(readFileSync(file, 'utf8')));
      expect(hits.map((file) => relative(ROOT, file))).toEqual([]);
    },
  );
});

/** Store-facing text the owner pastes into App Store Connect is held to the same claims. */
function storeTexts(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return storeTexts(path);
    return /\.(json|txt)$/.test(name) ? [path] : [];
  });
}

describe('store privacy claims', () => {
  const files = storeTexts(join(ROOT, 'docs', 'app-store'));

  it('scans the store metadata and reviewer notes', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(OVERCLAIMS.map((pattern) => [String(pattern), pattern] as const))(
    'no store text claims %s',
    (_label, pattern) => {
      const hits = files.filter((file) => pattern.test(readFileSync(file, 'utf8')));
      expect(hits.map((file) => relative(ROOT, file))).toEqual([]);
    },
  );
});
