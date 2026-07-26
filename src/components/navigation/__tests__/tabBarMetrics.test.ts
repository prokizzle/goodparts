import {
  TAB_BAR_BASE_MARGIN_BOTTOM,
  TAB_BAR_HEIGHT,
  TAB_BAR_OCCUPIED_HEIGHT,
} from '../tabBarMetrics';

describe('TAB_BAR_HEIGHT', () => {
  // Pinned to the values lifted out of the three NativeTabBar variants. Centralising
  // them was meant to change nothing visually; if one drifts, that promise broke and
  // the corresponding bar silently resized.
  it('matches each platform variant as-shipped', () => {
    expect(TAB_BAR_HEIGHT.base).toBe(68);
    expect(TAB_BAR_HEIGHT.ios).toBe(88);
    expect(TAB_BAR_HEIGHT.android).toBe(72);
  });

  it('only the floating base variant carries a bottom margin', () => {
    expect(TAB_BAR_BASE_MARGIN_BOTTOM).toBe(18);
  });
});

describe('TAB_BAR_OCCUPIED_HEIGHT', () => {
  // What RecordingSheet passes as bottomInset alongside detached, lifting the sheet
  // clear of the tab bar without covering it — a sheet that spans the bar also
  // intercepts its touches. It must describe the space the bar actually takes up, not
  // its raw height: the base variant floats, so ignoring its margin lifts too little.
  it('resolves to one of the real per-platform occupied heights', () => {
    expect([
      TAB_BAR_HEIGHT.ios,
      TAB_BAR_HEIGHT.android,
      TAB_BAR_HEIGHT.base + TAB_BAR_BASE_MARGIN_BOTTOM,
    ]).toContain(TAB_BAR_OCCUPIED_HEIGHT);
  });

  it('is never shorter than the shortest bar, so an overlay always clears it', () => {
    const shortest = Math.min(TAB_BAR_HEIGHT.base, TAB_BAR_HEIGHT.ios, TAB_BAR_HEIGHT.android);
    expect(TAB_BAR_OCCUPIED_HEIGHT).toBeGreaterThanOrEqual(shortest);
  });
});
