import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { Insight } from '../../data/model';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface } from '../GoodPartsPrimitives';

interface InsightBriefCardProps {
  insight: Insight;
  onPress?: () => void;
}

export function InsightBriefCard({ insight, onPress }: InsightBriefCardProps) {
  const accent = insight.accentColor || Colors.accent;
  return (
    <PressableSurface onPress={onPress} style={styles.insightCard} accessibilityLabel="Open today's brief">
      <View style={[styles.insightGlow, { backgroundColor: accent }]} />
      <View style={styles.insightLabelRow}>
        <View style={[styles.insightGlyphWrap, { backgroundColor: `${accent}24` }]}>
          <GoodPartsIcon name="sparkles" size={12} color={accent} />
        </View>
        <Text style={[styles.insightEyebrow, { color: accent }]}>
          {insight.type.toUpperCase()}
        </Text>
      </View>
      <Text style={styles.insightTitle}>{insight.title}</Text>
      <Text style={styles.insightBody}>{insight.body}</Text>
      <View style={styles.chipRow}>
        <View style={styles.readLink}>
          <Text style={styles.readLinkText}>Read</Text>
          <GoodPartsIcon name="chevronRight" size={14} color={Colors.accentDeep} />
        </View>
      </View>
    </PressableSurface>
  );
}

const styles = StyleSheet.create({
  insightCard: {
    marginHorizontal: 18,
    padding: 18,
    overflow: 'hidden',
  },
  insightGlow: {
    position: 'absolute',
    top: -36,
    right: -30,
    width: 146,
    height: 146,
    borderRadius: 73,
    opacity: 0.12,
  },
  insightLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 9,
  },
  insightGlyphWrap: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  insightEyebrow: {
    fontFamily: Typography.captionBold.fontFamily,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  insightTitle: {
    fontFamily: Typography.title2.fontFamily,
    fontSize: 21,
    lineHeight: 25,
    color: Colors.textPrimary,
  },
  insightBody: {
    marginTop: 9,
    fontSize: 13.5,
    lineHeight: 20,
    color: Colors.textSecondary,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
  },
  readLink: {
    minHeight: 30,
    marginLeft: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 1,
  },
  readLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.accentDeep,
  },
});
