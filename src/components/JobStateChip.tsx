import { View, Text, StyleSheet } from 'react-native';
import { JOB_STATES, JobState } from '../data/pipeline';
import { GoodPartsIcon, GoodPartsIconName } from './GoodPartsIcon';

interface Props {
  state: JobState;
  compact?: boolean;
}

export function JobStateChip({ state, compact = false }: Props) {
  const s = JOB_STATES[state];
  const icon = stateIcon(state);
  return (
    <View style={[styles.chip, compact && styles.chipCompact, { backgroundColor: `${s.tone}1a` }]}>
      <GoodPartsIcon name={icon} size={compact ? 10 : 11} color={s.tone} />
      <Text style={[styles.label, compact && styles.labelCompact, { color: s.tone }]}>
        {s.label}
      </Text>
    </View>
  );
}

function stateIcon(state: JobState): GoodPartsIconName {
  if (state === 'running') return 'spinner';
  if (state === 'queued') return 'hourglass';
  if (state === 'paused') return 'wifiOff';
  if (state === 'failed') return 'alert';
  return 'check';
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  chipCompact: { paddingHorizontal: 7, paddingVertical: 2 },
  label: { fontSize: 11.5, fontWeight: '600', letterSpacing: 0.3 },
  labelCompact: { fontSize: 10.5 },
});
