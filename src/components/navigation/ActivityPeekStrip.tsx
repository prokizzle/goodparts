import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface } from '../primitives';
import type { PeekSummary } from './activityDrawerState';

interface ActivityPeekStripProps {
  summary: PeekSummary;
  /** Toggle the drawer. */
  onPress: () => void;
  expanded: boolean;
}

/** The one-line always-visible processing strip under the app top bar. */
export function ActivityPeekStrip({ summary, onPress, expanded }: ActivityPeekStripProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const countLabel = summary.count > 1 ? ` · ${summary.count}` : '';

  return (
    <PressableSurface
      onPress={onPress}
      elevated={false}
      style={styles.strip}
      accessibilityLabel={`Activity. ${summary.label}, ${summary.count} in progress`}
      // The hint carries the action verb (review: a stable name + {expanded}
      // alone did not say what activating DOES); the name stays stable so
      // VoiceOver focus does not jump on toggle.
      accessibilityHint={expanded ? 'Hides the activity list' : 'Shows the activity list'}
      accessibilityState={{ expanded }}
    >
      <Text style={styles.label} numberOfLines={1}>
        {summary.label}
        {countLabel}
      </Text>
      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            { width: `${Math.round(summary.progress * 100)}%` as `${number}%`, backgroundColor: colors.accent },
          ]}
        />
      </View>
      <View style={{ transform: [{ rotate: expanded ? '-90deg' : '90deg' }] }}>
        <GoodPartsIcon name="chevronRight" size={14} color={colors.textMuted} />
      </View>
    </PressableSurface>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    strip: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: HitTarget,
      gap: 10,
      paddingHorizontal: 20,
      paddingVertical: 8,
      backgroundColor: colors.surfaceCard,
      borderBottomWidth: 1,
      borderBottomColor: colors.hairline,
    },
    label: { fontSize: 12.5, fontWeight: '600', color: colors.textSecondary, flexShrink: 1 },
    track: {
      flex: 1,
      height: 3,
      borderRadius: 2,
      backgroundColor: colors.hairline,
      overflow: 'hidden',
    },
    fill: { height: 3, borderRadius: 2 },
  });
