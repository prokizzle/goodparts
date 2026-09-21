import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * The wiring that keeps development builds out of production Sentry (GOO-692).
 *
 * `shouldReportToSentry` is a pure function with its own unit tests, but the rule only has
 * an effect where `Sentry.init` reads it, and that call lives in `app/_layout.tsx` — outside
 * `src/`, so outside the coverage gate entirely. Reverting `enabled` to `!!sentryDsn` would
 * pass typecheck and every test while restoring exactly the leak this ticket closed.
 *
 * What the leak costs is not hypothetical: the App Store screenshot-capture simulator run
 * carried a DSN, so fifteen events from an unsigned build whose keychain has no entitlement
 * landed in the production project, counted two simulator device IDs as affected users, and
 * auto-filed three P1 issues (GOO-689/690/691) that were marked escalating.
 *
 * Asserted statically rather than by importing the layout, following
 * `secureStoreOptionsContract.test.ts` and `expoConfigContract.test.ts`: importing it would
 * drag the whole native module graph in for a two-line contract.
 */

const LAYOUT = join(__dirname, '../../app/_layout.tsx');

describe('Sentry development gate', () => {
  const source = readFileSync(LAYOUT, 'utf8');

  it('derives the enabled flag from shouldReportToSentry, not from the DSN alone', () => {
    expect(source).toContain(
      'shouldReportToSentry(__DEV__, process.env.EXPO_PUBLIC_SENTRY_ENABLE_IN_DEV)',
    );
    expect(source).toContain('enabled: sentryEnabled');
  });

  // The native SDK persists a crash and sends it on the next launch without passing through
  // beforeSend, so the JS gate alone would let dev crashes through.
  it('gates native crash reporting on the same flag', () => {
    expect(source).toContain('enableNativeCrashHandling: sentryEnabled');
    expect(source).toContain('enableNative: sentryEnabled');
  });

  it('leaves no init flag gated on the DSN alone', () => {
    expect(source).not.toMatch(/enabled:\s*!!sentryDsn/);
    expect(source).not.toMatch(/enableNative\w*:\s*!!sentryDsn/);
  });
});
