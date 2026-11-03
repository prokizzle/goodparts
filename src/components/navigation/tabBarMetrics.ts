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
 * Values were lifted unchanged out of the variants; Android's has since moved to the
 * Material 3 NavigationBar height (GOO-924).
 */
export const TAB_BAR_HEIGHT = {
  /** NativeTabBar.tsx — floats, so it also carries a bottom margin. */
  base: 68,
  /**
   * NativeTabBar.ios.tsx — the bar's own height above the home indicator; the bottom safe-area
   * inset is added at runtime. Was a fixed 88 (54 + a 34pt home indicator), which left an empty
   * band on home-button iPhones, whose inset is 0 (goodparts-avw, HIG-07).
   */
  ios: 54,
  /**
   * NativeTabBar.android.tsx — Material 3 NavigationBar's container height (80dp); the
   * system bar inset is added at runtime. Was 72 for the segmented row it replaced (GOO-924).
   */
  android: 80,
} as const;

/** The base variant floats above the screen edge; only it has this margin. */
export const TAB_BAR_BASE_MARGIN_BOTTOM = 18;

/**
 * The base variant's bottom margin at render time: its floating gap PLUS the bottom
 * safe-area inset, so the bar clears the home indicator / gesture bar instead of
 * floating 18pt above the raw screen edge and under the system chrome.
 */
export function tabBarBaseMarginBottom(bottomInset: number): number {
  return TAB_BAR_BASE_MARGIN_BOTTOM + safeLength(bottomInset);
}

/** Which NativeTabBar variant Metro resolves for an OS — the key into TAB_BAR_HEIGHT. */
export type TabBarPlatform = keyof typeof TAB_BAR_HEIGHT;

export function tabBarPlatform(os: string = Platform.OS): TabBarPlatform {
  if (os === 'ios' || os === 'android') return os;
  return 'base';
}

/**
 * The height the tab bar's outer view should be laid out at.
 *
 * On Android, SDK 57 forces edge-to-edge on every OS version (the prebuild opt-out no
 * longer exists), so the system navigation bar — ~48dp on 3-button nav, ~24dp on gesture
 * nav — is drawn OVER the app rather than below it. The @expo/ui Compose Host uses window
 * insets only to clamp its size, never to pad, and places its content at the top; so the
 * bar has to grow by `bottomInset` itself or its buttons sit under the nav-bar scrim and
 * taps land on Back/Home/Recents (GOO-481).
 *
 * iOS grows by the inset too, so the bar sits on the home indicator on Face ID iPhones and
 * leaves no empty band on home-button ones (goodparts-avw). The base variant carries the inset
 * in its bottom MARGIN (tabBarBaseMarginBottom), not its height — adding it here would
 * double-pad.
 */
export function tabBarHostHeight(
  bottomInset: number,
  platform: TabBarPlatform = tabBarPlatform(),
): number {
  if (platform === 'base') return TAB_BAR_HEIGHT.base;
  return TAB_BAR_HEIGHT[platform] + safeLength(bottomInset);
}

/**
 * Vertical space the tab bar actually occupies on the current platform — what any
 * overlay anchored to the bottom of the screen must clear to sit ABOVE it rather than
 * under it. For the base variant that includes its floating margin, which the raw
 * height alone would miss; for Android it includes the system-bar inset the host grew
 * by, which the raw height alone would also miss.
 *
 * A function of the inset rather than a constant because the inset is only known at
 * render time — components read it from `useSafeAreaInsets()` (or the `insets` prop
 * react-navigation hands a custom tabBar) and pass it in, mirroring
 * `appTopBarContentOffset(insets.top)` at the other edge of the screen.
 */
export function tabBarOccupiedHeight(
  bottomInset: number,
  platform: TabBarPlatform = tabBarPlatform(),
): number {
  if (platform === 'base') return TAB_BAR_HEIGHT.base + tabBarBaseMarginBottom(bottomInset);
  return tabBarHostHeight(bottomInset, platform);
}

/**
 * Negative and non-finite insets are floored to 0. A NaN here would propagate into a
 * style height and collapse the bar; a negative one would shrink it back under the nav
 * bar — the same overlap bug arriving by a different route.
 */
function safeLength(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}
