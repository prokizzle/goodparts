import { InsightPlayButton } from './InsightPlayButton';
import { Text, View, Pressable } from 'react-native';
import { Insight } from '../../data/model';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface } from '../primitives';
import { insightAccentColor, insightEyebrowLabel } from './insightBriefSelectors';
import { plainEntryRefs } from './insightRefs';
import { makeStyles } from './InsightBriefCard.styles';

interface InsightBriefCardProps {
  insight: Insight;
  onPress?: () => void;
}

export function InsightBriefCard({ insight, onPress }: InsightBriefCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  // GOO-438: the glyph tint keeps the brand accent; the eyebrow text and the
  // glyph paired with it take the AA-clearing ink. See the selector.
  const accent = insightAccentColor(colors, insight);
  return (
    <PressableSurface style={styles.insightCard}>
      {/* `onPress` is optional, and without `disabled` an absent handler still left a
          focusable button that announced itself and then did nothing. */}
      <Pressable onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={`Open insight: ${insight.title}`}
        style={({ pressed }) => ({ backgroundColor: pressed ? colors.surfacePressed : 'transparent' })}>
        <View style={styles.insightLabelRow}>
          <View style={[styles.insightGlyphWrap, { backgroundColor: `${accent.fill}24` }]}>
            <GoodPartsIcon name="sparkles" size={12} color={accent.ink} />
          </View>
          <Text style={[type.microWide, { color: accent.ink }]} numberOfLines={1}>
            {insightEyebrowLabel(insight.type)}
          </Text>
        </View>
        {/* It leads home now (spec: "shown larger and first"), so it gets more room than it
            had under the old section head: 3 title lines, 5 body lines. */}
        <Text style={styles.insightTitle} numberOfLines={3}>
          {insight.title}
        </Text>
        {/* GOO-455: citation tokens flatten to labels — no nested links on a card. */}
        <Text style={styles.insightBody} numberOfLines={5}>
          {plainEntryRefs(insight.body, insight.evidence)}
        </Text>
      </Pressable>
      <View style={styles.chipRow}>
        <InsightPlayButton insight={insight} />
        <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [styles.readLink, { backgroundColor: pressed ? colors.surfacePressed : 'transparent' }]} accessibilityRole="button" accessibilityLabel={`Read ${insight.title}`}>
          <Text style={styles.readLinkText}>Read</Text>
          {/* GOO-438: chevron pairs with the "Read" label — same accentText ink. */}
          <GoodPartsIcon name="chevronRight" size={14} color={colors.accentText} />
        </Pressable>
      </View>
    </PressableSurface>
  );
}
