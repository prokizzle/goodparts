// Config guard for the Android dark-mode cold start and status bar (GOO-487), following
// expoConfigContract.test.ts. Separate file so parallel contract PRs do not collide.
import { readFileSync } from 'fs';
import { join } from 'path';
import { ColorsDark } from '../design-tokens/colors';
import {
  ACTIVITY_BACKGROUND,
  assignNightBackground,
} from '../../plugins/withAndroidNightBackground';

const config = JSON.parse(readFileSync(join(__dirname, '../../app.json'), 'utf8')).expo;

function pluginOptions(name: string): Record<string, unknown> | undefined {
  const entry = (config.plugins as unknown[]).find((p) =>
    Array.isArray(p) ? p[0] === name : p === name,
  );
  return Array.isArray(entry) ? (entry[1] as Record<string, unknown>) : undefined;
}

describe('Android dark window background', () => {
  // app.json's `backgroundColor` becomes values/colors.xml `activityBackground` and the
  // theme's windowBackground; Expo writes no dark counterpart, and the dark palette only
  // lands from JS after mount — so dark-mode users saw a light flash between splash hide
  // and the first frame. The plugin writes the same key into values-night.
  it('registers the night-background plugin with the dark palette background', () => {
    expect(pluginOptions('./plugins/withAndroidNightBackground')).toEqual({
      color: ColorsDark.background,
    });
  });

  it('keeps the light window background on the light palette', () => {
    expect(config.backgroundColor).toBe('#f4f1ec');
  });

  it('writes activityBackground into the night colours resource', () => {
    const empty = { resources: {} };
    const out = assignNightBackground(empty, '#1a1e18');
    expect(ACTIVITY_BACKGROUND).toBe('activityBackground');
    expect(out.resources.color).toEqual([
      { $: { name: 'activityBackground' }, _: '#1a1e18' },
    ]);
  });

  it('replaces rather than duplicates an existing entry', () => {
    const existing = {
      resources: { color: [{ $: { name: 'activityBackground' }, _: '#ffffff' }] },
    };
    const out = assignNightBackground(existing, '#1a1e18');
    expect(out.resources.color).toHaveLength(1);
    expect(out.resources.color[0]._).toBe('#1a1e18');
  });
});
