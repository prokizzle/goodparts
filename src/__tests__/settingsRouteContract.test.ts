import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

/**
 * Settings is a root Stack screen, never a hidden tab (goodparts-0fa).
 *
 * It used to be `<Tabs.Screen name="settings" options={{ href: null }} />`. expo-router 57 only
 * hid that tab's button; expo-router 58 maps `href: null` to `hidden: true`, and the bottom-tab
 * navigator then replaces any focused hidden tab with the first visible one. The gear's
 * `router.push('/settings')` drew an empty frame and landed on the journal, with no error to
 * report. On TestFlight 109 Settings could not be opened at all.
 *
 * Asserted statically, as rootStackInitialRouteContract.test.ts does: app/ is outside the
 * coverage gate and importing a layout would drag in the native module graph.
 */
const APP = join(__dirname, '../../app');
const read = (path: string) => readFileSync(join(APP, path), 'utf8');
// Every `name="..."` of a `<Tag ...` element, wherever the prop sits inside the tag.
const screenNames = (source: string, tag: string) =>
  [...source.matchAll(new RegExp(`<${tag}\\b(?:(?!/>)[\\s\\S])*?\\bname="([^"]+)"`, 'g'))].map((match) => match[1]);

describe('settings route', () => {
  it('declares no hidden tab, which expo-router 58 redirects away from', () => {
    expect(read('(tabs)/_layout.tsx')).not.toMatch(/href:\s*null/);
  });

  it('lives outside the tab group, at app/settings/index.tsx', () => {
    expect(existsSync(join(APP, '(tabs)/settings.tsx'))).toBe(false);
    expect(existsSync(join(APP, 'settings/index.tsx'))).toBe(true);
  });

  it('is a screen of the root Stack, so the gear pushes it and back pops it', () => {
    expect(screenNames(read('_layout.tsx'), 'Stack\\.Screen')).toContain('settings/index');
  });

  it('keeps every visible tab the bar shows', () => {
    expect(screenNames(read('(tabs)/_layout.tsx'), 'Tabs\\.Screen')).toEqual(['journal', 'mentions', 'parts', 'insights']);
  });
});
