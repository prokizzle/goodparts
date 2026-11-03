import { Platform } from 'react-native';
import {
  TAB_BAR_BASE_MARGIN_BOTTOM,
  TAB_BAR_HEIGHT,
  tabBarHostHeight,
  tabBarOccupiedHeight,
  tabBarPlatform,
} from '../tabBarMetrics';

describe('TAB_BAR_HEIGHT', () => {
  // Pinned to the values lifted out of the three NativeTabBar variants. Centralising
  // them was meant to change nothing visually; if one drifts, that promise broke and
  // the corresponding bar silently resized.
  it('matches each platform variant as-shipped', () => {
    expect(TAB_BAR_HEIGHT.base).toBe(68);
    expect(TAB_BAR_HEIGHT.ios).toBe(54);
    // GOO-924: Material 3 NavigationBar's container height, not the old segmented row's 72.
    // A host shorter than 80 clips the labels off the bottom of the bar.
    expect(TAB_BAR_HEIGHT.android).toBe(80);
  });

  it('only the floating base variant carries a bottom margin', () => {
    expect(TAB_BAR_BASE_MARGIN_BOTTOM).toBe(18);
  });
});

describe('tabBarPlatform', () => {
  it('maps the two native variants to themselves', () => {
    expect(tabBarPlatform('ios')).toBe('ios');
    expect(tabBarPlatform('android')).toBe('android');
  });

  it('sends every other OS to the floating base variant', () => {
    expect(tabBarPlatform('web')).toBe('base');
    expect(tabBarPlatform('macos')).toBe('base');
    expect(tabBarPlatform('windows')).toBe('base');
  });

  it('defaults to the running platform', () => {
    expect(tabBarPlatform()).toBe(tabBarPlatform(Platform.OS));
  });
});

describe('tabBarHostHeight', () => {
  // SDK 57 forces edge-to-edge on Android, so the bottom system bar (3-button nav ≈ 48dp,
  // gesture nav ≈ 24dp) is drawn OVER the app. The Compose Host places its row at the top,
  // so growing the Host by the inset is what lifts the buttons clear of the nav bar.
  it('adds the bottom inset on Android', () => {
    expect(tabBarHostHeight(48, 'android')).toBe(TAB_BAR_HEIGHT.android + 48);
    expect(tabBarHostHeight(24, 'android')).toBe(TAB_BAR_HEIGHT.android + 24);
    expect(tabBarHostHeight(0, 'android')).toBe(TAB_BAR_HEIGHT.android);
  });

  // goodparts-avw (HIG-07): the iOS bar sits on the home indicator, so it grows by the inset.
  // A home-button iPhone (inset 0) gets the bar alone, not a band sized for a home indicator.
  it('adds the bottom inset on iOS', () => {
    expect(tabBarHostHeight(34, 'ios')).toBe(88);
    expect(tabBarHostHeight(0, 'ios')).toBe(TAB_BAR_HEIGHT.ios);
  });

  // The base variant floats above the edge with its own margin.
  it('ignores the inset on the base variant', () => {
    expect(tabBarHostHeight(34, 'base')).toBe(TAB_BAR_HEIGHT.base);
  });

  // A NaN inset reaching a style height collapses the bar to nothing; a negative one
  // would shrink it under the nav bar — exactly the bug being fixed, by another route.
  it('floors non-finite and negative insets to zero', () => {
    expect(tabBarHostHeight(Number.NaN, 'android')).toBe(TAB_BAR_HEIGHT.android);
    expect(tabBarHostHeight(-12, 'android')).toBe(TAB_BAR_HEIGHT.android);
    expect(tabBarHostHeight(Number.POSITIVE_INFINITY, 'android')).toBe(TAB_BAR_HEIGHT.android);
  });

  it('defaults to the running platform', () => {
    expect(tabBarHostHeight(10)).toBe(tabBarHostHeight(10, tabBarPlatform(Platform.OS)));
  });
});

describe('tabBarOccupiedHeight', () => {
  // What RecordingSheet passes as bottomInset alongside detached, lifting the sheet
  // clear of the tab bar without covering it — a sheet that spans the bar also
  // intercepts its touches. It must describe the space the bar actually takes up, not
  // its raw height: the base variant floats, so ignoring its margin lifts too little,
  // and the Android bar now grows by the system inset, so ignoring that docks the sheet
  // on top of the buttons.
  it('tracks the Android host height, inset included', () => {
    expect(tabBarOccupiedHeight(48, 'android')).toBe(tabBarHostHeight(48, 'android'));
    expect(tabBarOccupiedHeight(0, 'android')).toBe(TAB_BAR_HEIGHT.android);
  });

  // The base bar's margin now carries the bottom inset (it would otherwise float under
  // the home indicator), so the space it occupies grows by that inset too.
  it('is the bare bar on iOS and bar plus floating margin plus inset for base', () => {
    expect(tabBarOccupiedHeight(34, 'ios')).toBe(tabBarHostHeight(34, 'ios'));
    expect(tabBarOccupiedHeight(34, 'base')).toBe(
      TAB_BAR_HEIGHT.base + TAB_BAR_BASE_MARGIN_BOTTOM + 34,
    );
    expect(tabBarOccupiedHeight(0, 'base')).toBe(TAB_BAR_HEIGHT.base + TAB_BAR_BASE_MARGIN_BOTTOM);
  });

  it('is never shorter than the shortest bar, so an overlay always clears it', () => {
    const shortest = Math.min(TAB_BAR_HEIGHT.base, TAB_BAR_HEIGHT.ios, TAB_BAR_HEIGHT.android);
    for (const platform of ['ios', 'android', 'base'] as const) {
      expect(tabBarOccupiedHeight(0, platform)).toBeGreaterThanOrEqual(shortest);
      expect(tabBarOccupiedHeight(Number.NaN, platform)).toBeGreaterThanOrEqual(shortest);
    }
  });

  it('defaults to the running platform', () => {
    expect(tabBarOccupiedHeight(10)).toBe(
      tabBarOccupiedHeight(10, tabBarPlatform(Platform.OS)),
    );
  });
});
