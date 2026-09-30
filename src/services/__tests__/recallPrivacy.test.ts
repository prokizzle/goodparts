import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

// GOO-789: recall Q&A is private by default. v1 has no share, export or copy control on a
// question or an answer (decision 031; Session Prep's packet, GOO-602, is separate), and no
// question or answer text goes to analytics or crash reporting (decision 029). This reads the
// recall sources and fails on any import or use that would open one of those paths, so the rule
// runs in CI rather than living only in review. The recall sources are src/services/recall*.ts,
// src/services/groundedRecall.ts, src/components/recall/ and any expo-router file under app/
// whose path names recall or ask: GOO-788's screen must live on one of those paths.

const SRC = join(__dirname, '..', '..');
const APP = join(SRC, '..', 'app');

/** Module specifiers recall must never import. */
const BARRED_MODULES: readonly [string, RegExp][] = [
  ['the content menu', /(^|\/)ContentMenu(\.|$)/],
  ['content actions', /(^|\/)contentActions(\.|$)/],
  ['expo-sharing', /^expo-sharing(\/|$)/],
  ['expo-clipboard', /^expo-clipboard(\/|$)/],
  ['PostHog', /posthog/i],
  ['Sentry', /(^|\/)sentry$|^@sentry\//i],
  ['expo-file-system', /^expo-file-system(\/|$)/],
  ['expo-print', /^expo-print(\/|$)/],
  ['the clipboard module', /^@react-native-clipboard\//],
];

/** React Native's Share sheet or Clipboard, imported by name. */
const BARRED_BINDING = /\b(Share|Clipboard)\b/;

/** Uses in the file body that open the same paths without a named import. */
const BARRED_USES: readonly [string, RegExp][] = [
  ['the Share sheet', /\.\s*Share\b/],
  ['the clipboard', /\.\s*Clipboard\b/],
  ['copyable text', /\bselectable\b/],
];

const IMPORT = /\bimport\s+(?:type\s+)?([\s\S]*?)\s*\bfrom\s*['"]([^'"]+)['"]/g;
const BARE_IMPORT = /\bimport\s*['"]([^'"]+)['"]/g;
const CALL_IMPORT = /\b(?:require|import)\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

/** Every barred import in `source`, as readable findings. */
function barredImports(source: string): string[] {
  const findings: string[] = [];
  const check = (specifier: string, clause = '') => {
    for (const [label, pattern] of BARRED_MODULES) {
      if (pattern.test(specifier)) findings.push(`${label} (${specifier})`);
    }
    const binding = BARRED_BINDING.exec(clause);
    if (binding) findings.push(`the ${binding[1] === 'Share' ? 'Share sheet' : 'clipboard'} (${specifier})`);
  };
  for (const match of source.matchAll(IMPORT)) check(match[2], match[1]);
  for (const match of source.matchAll(BARE_IMPORT)) check(match[1]);
  for (const match of source.matchAll(CALL_IMPORT)) check(match[1]);
  for (const [label, pattern] of BARRED_USES) {
    if (pattern.test(source)) findings.push(label);
  }
  return findings;
}

function sourcesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((dirent) => {
    const path = join(dir, dirent.name);
    if (dirent.isDirectory()) return dirent.name === '__tests__' ? [] : sourcesUnder(path);
    return /\.tsx?$/.test(dirent.name) ? [path] : [];
  });
}

/** An expo-router path that names recall or ask ("app/recall.tsx", "app/ask/[id].tsx"). */
const RECALL_ROUTE = /recall|(^|\/)ask([-./]|$)/i;

function recallSources(): string[] {
  const services = join(SRC, 'services');
  const serviceFiles = readdirSync(services)
    .filter((name) => /^(recall.*|groundedRecall)\.tsx?$/.test(name))
    .map((name) => join(services, name));
  const routes = sourcesUnder(APP).filter((path) => RECALL_ROUTE.test(relative(APP, path)));
  return [...serviceFiles, ...sourcesUnder(join(SRC, 'components', 'recall')), ...routes];
}

describe('recall privacy', () => {
  it('finds the recall sources it guards, so the check is never vacuous', () => {
    const files = recallSources().map((path) => relative(SRC, path));
    expect(files).toEqual(
      expect.arrayContaining([
        join('services', 'groundedRecall.ts'),
        join('services', 'recallAnswerGate.ts'),
        join('services', 'recallOutcome.ts'),
        join('components', 'recall', 'recallCopy.ts'),
        // GOO-788: the answer path's I/O, the screen, and the route that mounts it.
        join('services', 'recallClient.ts'),
        join('components', 'recall', 'AskJournalScreen.tsx'),
        join('components', 'recall', 'AskJournalResult.tsx'),
        join('..', 'app', 'ask.tsx'),
      ]),
    );
  });

  it('imports no share, export, clipboard or analytics path', () => {
    for (const path of recallSources()) {
      const file = relative(SRC, path);
      expect({ file, barred: barredImports(readFileSync(path, 'utf8')) }).toEqual({ file, barred: [] });
    }
  });

  // The scanner itself: each barred shape is caught, and an ordinary import is not.
  it.each([
    ["import { ContentMenu } from '../components/ContentMenu';", 'the content menu'],
    ["import { shareEntry } from '../../services/contentActions';", 'content actions'],
    ["import * as Sharing from 'expo-sharing';", 'expo-sharing'],
    ["import { setStringAsync } from 'expo-clipboard';", 'expo-clipboard'],
    ["import { capture } from '../analytics/posthog';", 'PostHog'],
    ["import { Share, View } from 'react-native';", 'the Share sheet'],
    ["import type {\n  Share,\n} from 'react-native';", 'the Share sheet'],
    ["import 'expo-clipboard';", 'expo-clipboard'],
    ["const Sharing = require('expo-sharing');", 'expo-sharing'],
    ["const menu = await import('./ContentMenu');", 'the content menu'],
    ["import * as Sentry from '@sentry/react-native';", 'Sentry'],
    ["import { captureException } from '../services/sentry';", 'Sentry'],
    ["import * as FileSystem from 'expo-file-system';", 'expo-file-system'],
    ["import { printAsync } from 'expo-print';", 'expo-print'],
    ["import Clipboard from '@react-native-clipboard/clipboard';", 'the clipboard module'],
    ["import { Clipboard } from 'react-native';", 'the clipboard'],
    ["import * as RN from 'react-native';\nRN.Share.share({ message: answer });", 'the Share sheet'],
    ["import * as RN from 'react-native';\nRN.Clipboard.setString(answer);", 'the clipboard'],
    ['<Text selectable>{answer}</Text>', 'copyable text'],
  ])('catches %s', (source, label) => {
    expect(barredImports(source).join(' ')).toContain(label);
  });

  it('reads recall routes under app/ and nothing else there', () => {
    expect(RECALL_ROUTE.test('recall.tsx')).toBe(true);
    expect(RECALL_ROUTE.test('(tabs)/recall/[id].tsx')).toBe(true);
    expect(RECALL_ROUTE.test('ask/index.tsx')).toBe(true);
    expect(RECALL_ROUTE.test('ask-journal.tsx')).toBe(true);
    expect(RECALL_ROUTE.test('settings/tasks.tsx')).toBe(false);
    expect(RECALL_ROUTE.test('entry/[id].tsx')).toBe(false);
  });

  it('lets ordinary imports through', () => {
    const source = [
      "import { View, Text } from 'react-native';",
      "import { detectCrisisSignal } from './crisisSignal';",
      "import { SharedValue } from 'react-native-reanimated';",
    ].join('\n');
    expect(barredImports(source)).toEqual([]);
  });
});
