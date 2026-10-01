import { readFileSync } from 'fs';
import { join } from 'path';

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

  it('sends no default PII, stated rather than left to the SDK default (GOO-891)', () => {
    // @sentry/react-native 7.x has no dataCollection option; sendDefaultPii is the switch for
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
});
