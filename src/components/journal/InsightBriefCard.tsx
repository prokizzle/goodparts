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
  const accent = insightAccentColor(insight);
  return (
    <PressableSurface onPress={onPress} style={styles.insightCard} accessibilityLabel="Open today's brief">
      <View style={[styles.insightGlow, { backgroundColor: accent }]} />
      <View style={styles.insightLabelRow}>
        <View style={[styles.insightGlyphWrap, { backgroundColor: `${accent}24` }]}>
          <GoodPartsIcon name="sparkles" size={12} color={accent} />
        </View>
        <Text style={[styles.insightEyebrow, { color: accent }]}>
          {insightEyebrowLabel(insight.type)}
        </Text>
      </View>
      <Text style={styles.insightTitle}>{insight.title}</Text>
      <Text style={styles.insightBody}>{insight.body}</Text>
      <View style={styles.chipRow}>
        <View style={styles.readLink}>
          <Text style={styles.readLinkText}>Read</Text>
          <GoodPartsIcon name="chevronRight" size={14} color={colors.accentDeep} />
        </View>
      </View>
    </PressableSurface>
  );
}
