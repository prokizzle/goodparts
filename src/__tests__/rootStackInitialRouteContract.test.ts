import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * The root Stack's first screen is `index`, the route that checks onboarding (GOO-1108).
 *
 * AppLockGate renders the lock screen in place of the app, so the root Stack unmounts while
 * locked. React Navigation drops an unmounted navigator's state, and on the remount after unlock
 * the StackRouter starts on its first route name: there is no URL to resolve, so `index` and its
 * onboarding check are skipped unless `index` is first. expo-router lists the screens a layout
 * names in that order, before the ones it leaves out, and `(tabs)` used to be first: unlocking
 * mid-onboarding landed on the journal with onboarding unfinished.
 *
 * Not `unstable_settings.initialRouteName`: that puts `index` under every deep-linked screen
 * (the widget's prompt link), and index's redirect would then navigate away from it.
 *
 * Asserted statically, as sentryDevGateContract.test.ts does: app/ is outside the coverage gate
 * and importing the layout would drag in the native module graph.
 */
const LAYOUT = join(__dirname, '../../app/_layout.tsx');

describe('root Stack', () => {
  const source = readFileSync(LAYOUT, 'utf8');

  it('names index as its first screen', () => {
    const screens = [...source.matchAll(/<Stack\.Screen\s+name="([^"]+)"/g)].map((match) => match[1]);
    expect(screens[0]).toBe('index');
  });

  it('sets no initial route that deep links would stack under', () => {
    expect(source).not.toMatch(/initialRouteName/);
  });
});
