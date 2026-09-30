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
});
