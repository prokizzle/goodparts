import { readdirSync, readFileSync } from 'fs';
import { join, relative } from 'path';

/**
 * The wiring that keeps content out of Sentry (GOO-865, GOO-666 finding E5).
 *
 * The scrubber and the sample rates are pure and tested in src/services, but they only take
 * effect where `Sentry.init` reads them, in `app/_layout.tsx`, which is outside the coverage gate.
 * Asserted statically, like sentryDevGateContract.test.ts, rather than by importing the layout.
 */

const LAYOUT = join(__dirname, '../../app/_layout.tsx');
const SENTRY_SERVICE = join(__dirname, '../services/sentry.ts');

describe('Sentry privacy wiring', () => {
  const layout = readFileSync(LAYOUT, 'utf8');
  const service = readFileSync(SENTRY_SERVICE, 'utf8');

  it('scrubs every event through beforeSendEvent', () => {
    expect(layout).toContain(
      'beforeSendEvent(event, __DEV__, process.env.EXPO_PUBLIC_SENTRY_ENABLE_IN_DEV)',
    );
  });

  it('scrubs every transaction through beforeSendTransactionEvent', () => {
    expect(layout).toMatch(/beforeSendTransaction\(event\) \{\s*return beforeSendTransactionEvent\(event\);/);
  });

  it('scrubs breadcrumbs through the service beforeBreadcrumb', () => {
    expect(layout).toMatch(/^\s*beforeBreadcrumb,$/m);
  });

  it('takes its sample rates from SENTRY_SAMPLE_RATES and sets none of its own', () => {
    expect(layout).toContain('...SENTRY_SAMPLE_RATES,');
    expect(layout).not.toMatch(/(traces|profiles|replaysSession|replaysOnError)SampleRate:/);
  });

  it('registers no session replay integration, and filters out the SDK default one', () => {
    expect(layout).not.toContain('mobileReplayIntegration(');
    expect(service).not.toContain('mobileReplayIntegration(');
    expect(service).toMatch(/REMOVED_DEFAULT_INTEGRATIONS[^\n]*'MobileReplay'/);
  });

  it('never attaches screenshots', () => {
    expect(layout).toContain('attachScreenshot: false');
  });

  it('never attaches the view hierarchy, which carries accessibility identifiers in v8 (GOO-1079)', () => {
    expect(layout).toMatch(/^\s*attachViewHierarchy: false,$/m);
    expect(layout).not.toMatch(/attachViewHierarchy: true/);
  });

  it('sends no default PII, stated rather than left to the SDK default (GOO-891)', () => {
    // @sentry/react-native 8.x has no dataCollection option; sendDefaultPii is the switch for
    // IP addresses, cookies and request headers. BecomingOne's layout states it the same way.
    expect(layout).toMatch(/^\s*sendDefaultPii: false,$/m);
    expect(layout).not.toMatch(/sendDefaultPii: true/);
  });

  it('names navigation transactions by route pattern, never by URL (GOO-891)', () => {
    // useFullPathsForNavigationRoutes joins navigator route NAMES (expo-router file patterns
    // such as entry/[id]), not params or URLs; beforeSendTransactionEvent parameterises any UUID
    // that reaches the name anyway.
    expect(service).toMatch(/useFullPathsForNavigationRoutes: true/);
    expect(service).not.toMatch(/useDispatchedActionData: true/);
  });

  it('sets the Sentry user only through the app-scoped id binding, never a uid (GOO-1016)', () => {
    expect(layout).toContain('bindAppSentryUser(useJournalStore, Sentry.setUser)');
    expect(layout).not.toMatch(/Sentry\.setUser\(/);
    expect(layout).not.toMatch(/initialScope/);
  });
});

/**
 * GOO-1016: no Supabase uid reaches a Sentry scope from GoodParts code. The user is set only by
 * services/sentryUser.ts (an app-scoped random id); nothing else touches the scope, and no capture
 * or breadcrumb call names a uid. Static, so it covers app/ (outside the coverage gate) too.
 *
 * What this scan does NOT prove: it reads the literal argument text of each call, plus property
 * assignments in files that use Sentry. A uid held in a variable or object literal built before
 * the call (`const tags = { uid }; captureException(e, { tags })`), or a capture function passed
 * by reference (`report: Sentry.captureException`) and called elsewhere, is not seen. Those paths
 * rely on the runtime assertions in sentryUser.test.ts and authEdgeCases.test.ts and on
 * `scrubEventUser` in beforeSend; this test is a tripwire for the obvious forms, not a proof.
 */
describe('no Supabase uid in any Sentry scope (GOO-1016)', () => {
  const ROOT = join(__dirname, '../..');
  const SOURCES = ['app', 'src'].flatMap((dir) => sourceFiles(join(ROOT, dir)));

  function sourceFiles(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(path);
      return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
    });
  }

  /** Source with comments removed, so prose about Sentry is not read as a call. */
  function code(file: string): string {
    return readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  }

  /** The argument text of every call to `callee`, matched by balanced parentheses. */
  function callArguments(source: string, callee: RegExp): string[] {
    const calls: string[] = [];
    for (const match of source.matchAll(callee)) {
      const start = match.index + match[0].length;
      let depth = 1;
      let quote: string | null = null;
      let i = start;
      for (; i < source.length && depth > 0; i++) {
        const ch = source[i];
        if (quote) {
          if (ch === '\\') i++;
          else if (ch === quote) quote = null;
        } else if (ch === "'" || ch === '"' || ch === '`') quote = ch;
        else if (ch === '(') depth++;
        else if (ch === ')') depth--;
      }
      calls.push(source.slice(start, i - 1));
    }
    return calls;
  }

  // `uid`, a camel-cased `…Uid`, or a user id under another name.
  const UID_NAME = /\buid\b|[a-z]Uid\b|\bUID\b|\buser_?[iI]d\b/;

  it('finds the source files', () => {
    expect(SOURCES.map((file) => relative(ROOT, file))).toEqual(
      expect.arrayContaining(['app/_layout.tsx', 'src/supabase/auth.ts', 'src/services/sentryUser.ts']),
    );
  });

  it('touches no Sentry scope but the user, and that only by reference in the layout', () => {
    const scopeSetters =
      /Sentry\.(setUser|setTags?|setContext|setExtras?|configureScope|withScope|getCurrentScope|getIsolationScope|getGlobalScope|getClient)\b/g;
    const found = SOURCES.flatMap((file) =>
      [...code(file).matchAll(scopeSetters)].map((m) => `${relative(ROOT, file)}: ${m[0]}`),
    );
    expect(found).toEqual(['app/_layout.tsx: Sentry.setTags', 'app/_layout.tsx: Sentry.setUser']);
  });

  // GOO-1112: the one tag call is the Test Lab device tag, built from Platform.constants only.
  it('sets tags only from the device, never from the account', () => {
    const layout = SOURCES.find((file) => relative(ROOT, file) === 'app/_layout.tsx')!;
    expect(callArguments(code(layout), /Sentry\.setTags\(/g)).toEqual([
      'testLabTags(Platform.OS, Platform.constants as AndroidBuildConstants)',
    ]);
  });

  // Calls whose arguments reach an event, a breadcrumb, a span or feedback.
  const CAPTURE_CALLEE =
    /\b(?:Sentry\.(?:captureException|captureMessage|captureEvent|captureFeedback|addBreadcrumb|startSpan|startSpanManual|startInactiveSpan)|addAppBreadcrumb)\(|\.setAttributes?\(/g;

  // `x.uid = …`, `tags.anonymousUid = …`, `extra.userId = …`: a uid put on an object that is then
  // handed to Sentry. Only checked in files that call Sentry, so store code is not swept in.
  const UID_PROPERTY_ASSIGNMENT = /\.\s*(?:uid|[A-Za-z]*[a-z]Uid|UID|user_?[iI]d)\s*=(?![=>])/g;
  const USES_SENTRY = /\bSentry\.|\baddAppBreadcrumb\(/;

  it('names no uid in any capture, breadcrumb, span or feedback call', () => {
    const callee = CAPTURE_CALLEE;
    const offending = SOURCES.flatMap((file) =>
      callArguments(code(file), callee)
        .filter((args) => UID_NAME.test(args))
        .map((args) => `${relative(ROOT, file)}: ${args.replace(/\s+/g, ' ').slice(0, 160)}`),
    );
    expect(offending).toEqual([]);
  });

  it('assigns no uid to a property in any file that calls Sentry', () => {
    const offending = SOURCES.flatMap((file) => {
      const source = code(file);
      if (!USES_SENTRY.test(source)) return [];
      return [...source.matchAll(UID_PROPERTY_ASSIGNMENT)].map((m) => `${relative(ROOT, file)}: ${m[0]}`);
    });
    expect(offending).toEqual([]);
  });

  it('would catch the reports GOO-1016 removed, in the form they were written', () => {
    // The redeem-failure report built its tags before the call; the uid went in by assignment,
    // outside the captureException(...) text. The assignment check is what catches that one.
    const removed = `Sentry.captureMessage('m', { extra: { destinationUid } });
      const tags = { stage: 'redeem' };
      if (sourceUid) tags.anonymousUid = sourceUid;
      Sentry.captureException(e, { tags, extra: { anonymousUid: sourceUid ?? null } });
      addAppBreadcrumb('auth', 'x', { uid });`;
    expect(callArguments(removed, CAPTURE_CALLEE).filter((args) => UID_NAME.test(args))).toHaveLength(3);
    expect([...removed.matchAll(UID_PROPERTY_ASSIGNMENT)].map((m) => m[0])).toEqual(['.anonymousUid =']);
    expect(USES_SENTRY.test(removed)).toBe(true);
  });

  it('would catch a uid on a span, span attribute or feedback', () => {
    const spans = `Sentry.startSpan({ name: 'n', attributes: { userId } }, run);
      Sentry.startInactiveSpan({ name: 'n', attributes: { uid } });
      span.setAttribute('uid', uid);
      span.setAttributes({ ownerUid });
      Sentry.captureFeedback({ message: 'm', name: user_id });`;
    expect(callArguments(spans, CAPTURE_CALLEE).filter((args) => UID_NAME.test(args))).toHaveLength(5);
  });

  it('does not read ordinary words or comparisons as a uid', () => {
    expect(UID_NAME.test("'fluid guide build'")).toBe(false);
    expect('if (state.uid === next) return;'.match(UID_PROPERTY_ASSIGNMENT)).toBeNull();
    expect('const pick = (s) => s.uid => 1;'.match(UID_PROPERTY_ASSIGNMENT)).toBeNull();
  });
});
