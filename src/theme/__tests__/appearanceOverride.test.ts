import { Appearance } from 'react-native';
import { applyAppearanceOverride, appearanceOverride } from '../appearanceOverride';

// goodparts-3vp (HIG-05): the in-app Light/Dark choice swapped only the JS palette, so alerts, the
// share sheet and the keyboard kept the device's appearance.
describe('appearanceOverride', () => {
  it('forces light or dark, and hands System back to the device', () => {
    expect(appearanceOverride('light')).toBe('light');
    expect(appearanceOverride('dark')).toBe('dark');
    // RN 0.88 takes 'unspecified', not null: its native setters read a string.
    expect(appearanceOverride('system')).toBe('unspecified');
  });
});

describe('applyAppearanceOverride', () => {
  it('sets the native override for the choice', () => {
    const set = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
    applyAppearanceOverride('dark');
    applyAppearanceOverride('system');
    expect(set.mock.calls).toEqual([['dark'], ['unspecified']]);
    set.mockRestore();
  });

  it('keeps the JS theme working when the native call throws', () => {
    const set = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {
      throw new Error('no native module');
    });
    expect(() => applyAppearanceOverride('light')).not.toThrow();
    set.mockRestore();
  });
});
