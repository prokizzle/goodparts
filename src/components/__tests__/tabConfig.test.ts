import { TAB_ROUTE_NAMES, TAB_CONFIG, makeTabColors, isGoodPartsTabRoute } from '../navigation/tabConfig';
import { Colors } from '../../design-tokens/colors';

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

describe('makeTabColors', () => {
  it('maps theme colors to active, inactive, surface, and border', () => {
    const tabColors = makeTabColors(Colors);
    expect(tabColors.active).toBe(Colors.primary);
    expect(tabColors.inactive).toBe(Colors.textMuted);
    expect(tabColors.surface).toBe(Colors.surfaceCard);
    expect(tabColors.border).toBe(Colors.hairline);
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
