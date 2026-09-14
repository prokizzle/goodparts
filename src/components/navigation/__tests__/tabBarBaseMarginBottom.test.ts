import { TAB_BAR_BASE_MARGIN_BOTTOM, tabBarBaseMarginBottom } from '../tabBarMetrics';

describe('tabBarBaseMarginBottom', () => {
  // The floating bar must clear the home indicator / gesture bar, not just the raw
  // screen edge — otherwise it floats under the system chrome.
  it('adds the bottom safe-area inset to the floating margin', () => {
    expect(tabBarBaseMarginBottom(34)).toBe(TAB_BAR_BASE_MARGIN_BOTTOM + 34);
  });

  it('is the bare floating margin with no inset', () => {
    expect(tabBarBaseMarginBottom(0)).toBe(TAB_BAR_BASE_MARGIN_BOTTOM);
  });

  it('floors non-finite and negative insets to zero', () => {
    expect(tabBarBaseMarginBottom(Number.NaN)).toBe(TAB_BAR_BASE_MARGIN_BOTTOM);
    expect(tabBarBaseMarginBottom(-8)).toBe(TAB_BAR_BASE_MARGIN_BOTTOM);
  });
});
