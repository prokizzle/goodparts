import { Text, View } from 'react-native';
import { Insight } from '../../data/model';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface } from '../primitives';
import { insightAccentColor, insightEyebrowLabel } from './insightBriefSelectors';
import { makeStyles } from './InsightBriefCard.styles';

interface InsightBriefCardProps {
  insight: Insight;
  onPress?: () => void;
}

export function InsightBriefCard({ insight, onPress }: InsightBriefCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  // GOO-438: fills (glow, glyph tint) keep the brand accent; the eyebrow text
  // and the glyph paired with it take the AA-clearing ink. See the selector.
  const accent = insightAccentColor(colors, insight);
  return (
    <PressableSurface onPress={onPress} style={styles.insightCard} accessibilityLabel="Open today's brief">
      <View style={[styles.insightGlow, { backgroundColor: accent.fill }]} />
      <View style={styles.insightLabelRow}>
        <View style={[styles.insightGlyphWrap, { backgroundColor: `${accent.fill}24` }]}>
          <GoodPartsIcon name="sparkles" size={12} color={accent.ink} />
        </View>
        <Text style={[styles.insightEyebrow, { color: accent.ink }]}>
          {insightEyebrowLabel(insight.type)}
        </Text>
      </View>
      <Text style={styles.insightTitle}>{insight.title}</Text>
      <Text style={styles.insightBody}>{insight.body}</Text>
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
