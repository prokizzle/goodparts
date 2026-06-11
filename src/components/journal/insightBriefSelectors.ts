import { Colors } from '../../design-tokens/colors';
import { Insight } from '../../data/model';

export function insightAccentColor(insight: Pick<Insight, 'accentColor'>): string {
  return insight.accentColor || Colors.accent;
}

export function insightEyebrowLabel(type: string): string {
  return type.toUpperCase();
}
