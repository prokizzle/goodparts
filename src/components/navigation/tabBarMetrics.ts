import { Platform } from 'react-native';

/**
 * Single source of truth for the custom tab bar's height.
 *
 * The three NativeTabBar variants are genuinely different heights — the iOS bar is
 * taller to sit with the home indicator, Android follows Material, and the base
 * variant is shorter but floats with a bottom margin. Each previously hardcoded its
 * own number, which was fine while nothing else needed to know: RecordingSheet does,
 * because it docks above the bar, and a sheet sized against the wrong platform's bar
 * either overlaps it or leaves a gap.
 *
 * Values are unchanged from the variants they were lifted out of — this centralises
 * them, it does not retune the tab bar.
 */
export const TAB_BAR_HEIGHT = {
  /** NativeTabBar.tsx — floats, so it also carries a bottom margin. */
  base: 68,
  /** NativeTabBar.ios.tsx */
  ios: 88,
  /** NativeTabBar.android.tsx */
  android: 72,
} as const;

/** The base variant floats above the screen edge; only it has this margin. */
export const TAB_BAR_BASE_MARGIN_BOTTOM = 18;

/**
 * Vertical space the tab bar actually occupies on the current platform — what any
 * overlay anchored to the bottom of the screen must clear to sit ABOVE it rather than
 * under it. For the base variant that includes its floating margin, which the raw
 * height alone would miss.
 */
export const TAB_BAR_OCCUPIED_HEIGHT: number = Platform.select({
  ios: TAB_BAR_HEIGHT.ios,
  android: TAB_BAR_HEIGHT.android,
  default: TAB_BAR_HEIGHT.base + TAB_BAR_BASE_MARGIN_BOTTOM,
}) as number;
