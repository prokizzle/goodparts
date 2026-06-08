import type { SFSymbol } from 'sf-symbols-typescript';
import { Colors } from '../../design-tokens/colors';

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

export const TAB_COLORS = {
  active: Colors.primary,
  inactive: Colors.textMuted,
  surface: 'rgba(255,255,255,0.88)',
  border: 'rgba(46,59,42,0.08)',
} as const;

export function isGoodPartsTabRoute(name: string): name is GoodPartsTabRoute {
  return TAB_ROUTE_NAMES.includes(name as GoodPartsTabRoute);
}
