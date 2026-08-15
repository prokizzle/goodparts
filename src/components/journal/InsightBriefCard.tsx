import { Text, View } from 'react-native';
import { Insight } from '../../data/model';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface } from '../primitives';
import { insightAccentColor, insightEyebrowLabel, insightGlowAlpha } from './insightBriefSelectors';
import { plainEntryRefs } from './insightRefs';
import { makeStyles } from './InsightBriefCard.styles';

interface InsightBriefCardProps {
  insight: Insight;
  onPress?: () => void;
}

export function InsightBriefCard({ insight, onPress }: InsightBriefCardProps) {
  const { colors, type, resolved } = useTheme();
  const styles = makeStyles(colors, type);
  // GOO-438: fills (glow, glyph tint) keep the brand accent; the eyebrow text
  // and the glyph paired with it take the AA-clearing ink. See the selector.
  const accent = insightAccentColor(colors, insight);
  return (
    <PressableSurface
      onPress={onPress}
      style={styles.insightCard}
      accessibilityLabel={`Open today's brief: ${insight.title}`}
    >
      {/* GOO-451: glow opacity is per-scheme — at a flat 12% the light composite
          converged with the canvas colour and read as a hole in the card. */}
      <View
        style={[styles.insightGlow, { backgroundColor: accent.fill, opacity: insightGlowAlpha(resolved) }]}
      />
      <View style={styles.insightLabelRow}>
        <View style={[styles.insightGlyphWrap, { backgroundColor: `${accent.fill}24` }]}>
          <GoodPartsIcon name="sparkles" size={12} color={accent.ink} />
        </View>
        <Text style={[styles.insightEyebrow, { color: accent.ink }]}>
          {insightEyebrowLabel(insight.type)}
        </Text>
      </View>
      <Text style={styles.insightTitle}>{insight.title}</Text>
      {/* GOO-455: citation tokens flatten to labels — no nested links on a card. */}
      <Text style={styles.insightBody}>{plainEntryRefs(insight.body, insight.evidence)}</Text>
      <View style={styles.chipRow}>
        <View style={styles.readLink}>
          <Text style={styles.readLinkText}>Read</Text>
          {/* GOO-438: chevron pairs with the "Read" label — same accentText ink. */}
          <GoodPartsIcon name="chevronRight" size={14} color={colors.accentText} />
        </View>
      </View>
    </PressableSurface>
  );
}
