import { Appearance } from 'react-native';
import type { ThemeScheme } from '../services/appearancePreferences';

/** What RN's Appearance.setColorScheme takes in 0.88: 'unspecified' follows the device. */
export type AppearanceOverride = 'light' | 'dark' | 'unspecified';

/**
 * The native appearance for the in-app theme choice (goodparts-3vp, HIG-05). Light and Dark set
 * the window's overrideUserInterfaceStyle on iOS and AppCompat's night mode on Android, so system
 * UI (alerts, the share sheet, the keyboard, date pickers) follows the app. System clears it.
 */
export function appearanceOverride(scheme: ThemeScheme): AppearanceOverride {
  return scheme === 'system' ? 'unspecified' : scheme;
}

/**
 * Applies the override. A failure leaves only system UI on the device's appearance; the JS theme
 * still follows the choice, so it is not reported.
 */
export function applyAppearanceOverride(scheme: ThemeScheme): void {
  try {
    Appearance.setColorScheme(appearanceOverride(scheme));
  } catch {
    // Native module missing (tests, a broken build): the in-app palette still switches.
  }
}
