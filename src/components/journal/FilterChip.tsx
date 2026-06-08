import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';

interface FilterChipProps {
  label: string;
  active: boolean;
  tone?: string;
  onPress: () => void;
}

export function FilterChip({ label, active, tone = Colors.primary, onPress }: FilterChipProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.filterChip, active && { backgroundColor: Colors.primary, borderColor: Colors.primary }]}
      activeOpacity={0.74}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <View style={[styles.filterDot, { backgroundColor: active ? Colors.white : tone }]} />
      <Text style={[styles.filterText, active && styles.filterTextActive]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  filterChip: {
    minHeight: 36,
    maxWidth: 132,
    paddingHorizontal: 13,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.72)',
    borderWidth: 0.5,
    borderColor: 'rgba(46,59,42,0.10)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  filterText: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
  },
  filterTextActive: {
    color: Colors.white,
  },
});
