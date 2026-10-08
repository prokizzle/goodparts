import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * Imported past writing is never shared (GOO-784 acceptance: "no share of imported corpus"): the
 * import flow names no share sheet, no clipboard, no email or text message and no link out. Asserted
 * against the flow's own source, as letterNoSendContract.test.ts does for the unsent letter, because
 * the screen's tests mock the platform and could not see a file that started reaching for one.
 * Entry detail hides Share for an imported entry (EntryDetailScreen tests).
 */

const APP_ROOT = join(__dirname, '../..');
const FORBIDDEN = [
  /\bShare\b/,
  /\bContentMenu\b/,
  /\bLinking\b/,
  /mailto:/,
  /\bsms:/,
  /expo-sharing/,
  /expo-clipboard/,
  /expo-mail-composer/,
  /expo-sms/,
  /expo-linking/,
  /openExternalLink/,
];

const sourcesIn = (dir: string) =>
  readdirSync(join(APP_ROOT, dir))
    .filter((name) => /\.tsx?$/.test(name))
    .map((name) => join(APP_ROOT, dir, name));

// The GOO-918 gate the import uses.
const COLLECTION_GRANT_FILES = [
  'src/services/collectionGrant.ts',
  'src/hooks/useCollectionGrantStatus.ts',
  'src/components/consent/CollectionGrantNote.tsx',
].map((path) => join(APP_ROOT, path));

const files = [
  join(APP_ROOT, 'app/import.tsx'),
  ...sourcesIn('src/components/journalImport'),
  ...sourcesIn('src/services/journalImport'),
  join(APP_ROOT, 'src/supabase/journalImports.ts'),
  join(APP_ROOT, 'src/supabase/journalImportMapper.ts'),
  join(APP_ROOT, 'src/supabase/partSuggestions.ts'),
  ...COLLECTION_GRANT_FILES,
].map((path) => ({ relative: path.slice(APP_ROOT.length + 1), source: readFileSync(path, 'utf8') }));

describe('the journal import never shares the imported writing', () => {
  it('finds the import files at all', () => {
    expect(files.map((f) => f.relative)).toEqual(
      expect.arrayContaining([
        'app/import.tsx',
        'src/components/journalImport/ImportReviewStep.tsx',
        'src/components/journalImport/ImportProgressStep.tsx',
        'src/services/journalImport/pickJournalExport.ts',
        'src/services/journalImport/submitJournalImport.ts',
        'src/supabase/journalImports.ts',
      ]),
    );
  });

  it('reads the GOO-918 collection-grant gate', () => {
    expect(files.map((f) => f.relative)).toEqual(expect.arrayContaining(['src/services/collectionGrant.ts', 'src/components/consent/CollectionGrantNote.tsx']));
  });

  it('catches a way out that is only imported, not called', () => {
    expect(FORBIDDEN.some((pattern) => pattern.test("import * as Clipboard from 'expo-clipboard';"))).toBe(true);
  });

  it.each(files.map((f) => [f.relative, f.source]))('%s names no way to share it', (_relative, source) => {
    for (const pattern of FORBIDDEN) expect(source).not.toMatch(pattern);
  });

  it('sends the writing only through import_entries, after the collection grant', () => {
    const submit = files.find((f) => f.relative.endsWith('submitJournalImport.ts'))!.source;
    expect(submit.indexOf('deps.requireGrant')).toBeGreaterThan(-1);
    expect(submit.indexOf('await grantRefusal(deps')).toBeGreaterThan(-1);
    expect(submit.indexOf('await grantRefusal(deps')).toBeLessThan(submit.indexOf('await deps.importEntries'));
    const screen = files.find((f) => f.relative === 'app/import.tsx')!.source;
    expect(screen).not.toMatch(/importJournalEntries\(/);
  });
});
