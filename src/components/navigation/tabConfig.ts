import type { SFSymbol } from 'sf-symbols-typescript';
import type { ThemeColors } from '../../design-tokens/colors';

export const TAB_ROUTE_NAMES = ['journal', 'mentions', 'parts', 'insights'] as const;

export type GoodPartsTabRoute = typeof TAB_ROUTE_NAMES[number];

export const TAB_CONFIG: Record<GoodPartsTabRoute, {
  label: string;
  iosSymbol: SFSymbol;
}> = {
  journal: { label: 'Journal', iosSymbol: 'book.fill' },
  mentions: { label: 'Mentions', iosSymbol: 'tag.fill' },
  parts: { label: 'Parts', iosSymbol: 'person.2.fill' },
  insights: { label: 'Insights', iosSymbol: 'sparkles' },
};

export function makeTabColors(colors: ThemeColors) {
  return {
    active: colors.primary,
    inactive: colors.textMuted,
    // GOO-449: the tab bar FLOATS over scrolling content — floating tier,
    // not the resting card fill it shared with the content under it.
    surface: colors.surfaceFloating,
    border: colors.hairline,
  };
}

export function isGoodPartsTabRoute(name: string): name is GoodPartsTabRoute {
  return TAB_ROUTE_NAMES.includes(name as GoodPartsTabRoute);
}
