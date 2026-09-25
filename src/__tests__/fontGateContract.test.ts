import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * The root layout's font gate (GOO-549).
 *
 * `useFontGate` is a covered hook with its own tests, but the gate only works where the root
 * layout reads it, and `app/_layout.tsx` is outside the coverage gate. Gating the render on
 * `fontsLoaded || fontError` again would pass typecheck and every test while restoring the
 * unbounded wait on the launch image.
 *
 * Asserted statically, following `sentryDevGateContract.test.ts`: importing the layout would
 * drag the whole native module graph in.
 */

const LAYOUT = join(__dirname, '../../app/_layout.tsx');

describe('root layout font gate', () => {
  const source = readFileSync(LAYOUT, 'utf8');

  it('renders and hides the splash on the gate, not on the raw useFonts result', () => {
    expect(source).toContain('const fontsReady = useFontGate(fontsLoaded, fontError);');
    expect(source).toContain('if (!fontsReady) return null;');
    expect(source).not.toMatch(/if \(!fontsLoaded && !fontError\) return null;/);
    expect(source).not.toMatch(/if \(fontsLoaded \|\| fontError\) SplashScreen\.hideAsync\(\);/);
  });

  it('catches a hideAsync rejection', () => {
    expect(source).toMatch(/SplashScreen\.hideAsync\(\)\.catch\(/);
  });
});
