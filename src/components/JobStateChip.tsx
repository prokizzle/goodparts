import { View, Text, StyleSheet } from 'react-native';
import { JobState, JOB_STATES } from '../data/pipeline';
import { Radius } from '../design-tokens/spacing';
import { FontFamilies, Tracking } from '../design-tokens/typography';
import { GoodPartsIcon } from './GoodPartsIcon';
import { jobStateIcon } from './jobStateIcon';

interface Props {
  state: JobState;
  compact?: boolean;
}

export function JobStateChip({ state, compact = false }: Props) {
  const s = JOB_STATES[state];
  const icon = jobStateIcon(state);
  return (
    <View style={[styles.chip, compact && styles.chipCompact, { backgroundColor: `${s.tone}1a` }]}>
      <GoodPartsIcon name={icon} size={compact ? 10 : 11} color={s.tone} />
      <Text style={[styles.label, compact && styles.labelCompact, { color: s.tone }]}>
        {s.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 3, borderRadius: Radius.pill },
  chipCompact: { paddingHorizontal: 7, paddingVertical: 2 },
  label: { fontFamily: FontFamilies.sansBold, fontSize: 11.5, fontWeight: '600', letterSpacing: Tracking.subtle },
  labelCompact: { fontSize: 10.5 },
});
