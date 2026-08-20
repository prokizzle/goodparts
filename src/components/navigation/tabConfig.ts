import type { SFSymbol } from 'sf-symbols-typescript';
import type { ImageSourcePropType } from 'react-native';
import type { ThemeColors } from '../../design-tokens/colors';

export const TAB_ROUTE_NAMES = ['journal', 'mentions', 'parts', 'insights'] as const;

export type GoodPartsTabRoute = typeof TAB_ROUTE_NAMES[number];

export const TAB_CONFIG: Record<GoodPartsTabRoute, {
  label: string;
  iosSymbol: SFSymbol;
  /** GOO-502: VectorDrawable for the Compose tab bar, GENERATED from the same
   *  Ionicons glyphs GoodPartsIcon renders (scripts/generate-tab-icons.py) —
   *  one icon language across platforms, no hand-drawn assets. */
  androidIcon: ImageSourcePropType;
}> = {
  journal: { label: 'Journal', iosSymbol: 'book.fill', androidIcon: require('../../../assets/tab-icons/journal.xml') },
  mentions: { label: 'Mentions', iosSymbol: 'tag.fill', androidIcon: require('../../../assets/tab-icons/mentions.xml') },
  parts: { label: 'Parts', iosSymbol: 'person.2.fill', androidIcon: require('../../../assets/tab-icons/parts.xml') },
  insights: { label: 'Insights', iosSymbol: 'sparkles', androidIcon: require('../../../assets/tab-icons/insights.xml') },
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
