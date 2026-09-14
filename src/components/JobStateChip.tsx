import { View, Text, StyleSheet } from 'react-native';
import { JobState, JOB_STATES } from '../data/pipeline';
import { jobStateTone } from '../data/jobTones';
import { Radius, Spacing } from '../design-tokens/spacing';
import { useTheme } from '../theme/ThemeContext';
import { GoodPartsIcon } from './GoodPartsIcon';
import { jobStateIcon } from './jobStateIcon';

interface Props {
  state: JobState;
  compact?: boolean;
}

export function JobStateChip({ state, compact = false }: Props) {
  const { colors, type } = useTheme();
  const s = JOB_STATES[state];
  // Theme-aware: JOB_STATES[state].tone is a light-palette hex.
  const tone = jobStateTone(colors, state);
  const icon = jobStateIcon(state);
  return (
    <View style={[styles.chip, compact && styles.chipCompact, { backgroundColor: `${tone}1a` }]}>
      <GoodPartsIcon name={icon} size={compact ? 10 : 11} color={tone} />
      {/* `error` is a fill token and fails AA as text on its own tint; the label uses errorText. */}
      <Text
        style={[type.chipLabel, compact && styles.labelCompact, { color: state === 'failed' ? colors.errorText : tone }]}
        numberOfLines={1}
      >
        {s.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    borderRadius: Radius.pill,
  },
  chipCompact: { paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xs / 2 },
  labelCompact: { fontSize: 10.5 },
});
