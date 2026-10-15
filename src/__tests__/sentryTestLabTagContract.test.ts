import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Google Play's pre-launch devices are tagged at Sentry.init (GOO-1112). The detection is covered in
 * testLabDevice.test.ts; this holds the wiring, which lives in app/_layout.tsx, outside the coverage
 * gate. Static, as sentryDevGateContract.test.ts is.
 */
const LAYOUT = join(__dirname, '../../app/_layout.tsx');

describe('Sentry Test Lab tag', () => {
  it('sets the tags on the scope right after init, from Platform.constants', () => {
    const source = readFileSync(LAYOUT, 'utf8');
    const init = source.indexOf('Sentry.init(');
    const tagged = source.indexOf('Sentry.setTags(testLabTags(Platform.OS, Platform.constants as AndroidBuildConstants));');
    expect(init).toBeGreaterThan(-1);
    expect(tagged).toBeGreaterThan(init);
  });
});
