import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Cold-start wiring contract for PostHog (GOO-773).
 *
 * The helper itself is covered in `src/services/__tests__/posthog*.test.ts`, but nothing in
 * `src/` imports the root layout. Without a static contract like this, deleting the boot call
 * from `app/_layout.tsx` would leave the helper green while shipping a binary with the native
 * SDK present but never initialised.
 */

const LAYOUT = join(__dirname, '../../app/_layout.tsx');

describe('PostHog bootstrap contract', () => {
  const source = readFileSync(LAYOUT, 'utf8');

  it('imports the shared PostHog bootstrap helper instead of constructing the SDK inline', () => {
    expect(source).toMatch(/import\s+\{\s*configurePostHog\s*\}\s+from\s+["']\.\.\/src\/services\/posthog["'];/);
    expect(source).not.toContain("new PostHog(");
  });

  it('boots PostHog during the cold-start initialization effect', () => {
    expect(source).toContain('void configurePostHog();');
  });

  // GOO-776: the funnel's app_opened is wired once, in the root layout. The hook itself is
  // covered in useAppOpenedMetric.test.ts; this keeps it from being dropped from the layout.
  it('counts app opens from the root layout', () => {
    expect(source).toMatch(/import\s+\{\s*useAppOpenedMetric\s*\}\s+from\s+["']\.\.\/src\/hooks\/useAppOpenedMetric["'];/);
    expect(source).toContain('useAppOpenedMetric();');
  });
});
