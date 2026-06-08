import { TAB_ROUTE_NAMES, TAB_CONFIG, TAB_COLORS, isGoodPartsTabRoute } from '../navigation/tabConfig';

describe('TAB_ROUTE_NAMES', () => {
  it('has the four main tabs', () => {
    expect(TAB_ROUTE_NAMES).toEqual(['journal', 'mentions', 'parts', 'insights']);
  });
});

describe('TAB_CONFIG', () => {
  it('has entries for all tab routes', () => {
    for (const name of TAB_ROUTE_NAMES) {
      expect(TAB_CONFIG[name]).toBeDefined();
      expect(TAB_CONFIG[name].label).toBeTruthy();
      expect(TAB_CONFIG[name].iosSymbol).toBeTruthy();
    }
  });
});

describe('TAB_COLORS', () => {
  it('defines active, inactive, surface, and border colors', () => {
    expect(TAB_COLORS.active).toBeTruthy();
    expect(TAB_COLORS.inactive).toBeTruthy();
    expect(TAB_COLORS.surface).toBeTruthy();
    expect(TAB_COLORS.border).toBeTruthy();
  });
});

describe('isGoodPartsTabRoute', () => {
  it('returns true for known tab routes', () => {
    expect(isGoodPartsTabRoute('journal')).toBe(true);
    expect(isGoodPartsTabRoute('mentions')).toBe(true);
    expect(isGoodPartsTabRoute('parts')).toBe(true);
    expect(isGoodPartsTabRoute('insights')).toBe(true);
  });

  it('returns false for unknown routes', () => {
    expect(isGoodPartsTabRoute('settings')).toBe(false);
    expect(isGoodPartsTabRoute('unknown')).toBe(false);
    expect(isGoodPartsTabRoute('')).toBe(false);
  });
});
