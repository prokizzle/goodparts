import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

interface FilterChipProps {
  label: string;
  active: boolean;
  tone?: string;
  onPress: () => void;
}

export function FilterChip({ label, active, tone, onPress }: FilterChipProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const resolvedTone = tone ?? colors.primary;
  return (
    <TouchableOpacity
      onPress={onPress}
      style={[styles.filterChip, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}
      activeOpacity={0.74}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <View style={[styles.filterDot, { backgroundColor: active ? colors.white : resolvedTone }]} />
      <Text style={[styles.filterText, active && styles.filterTextActive]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    filterChip: {
      minHeight: 36,
      // No width cap: the rail scrolls horizontally, so each chip sizes to its
      // full label instead of truncating.
      paddingHorizontal: 13,
      borderRadius: 999,
      backgroundColor: c.surfaceCard,
      borderWidth: 0.5,
      borderColor: c.hairline,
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
      fontSize: 13,
      fontWeight: '700',
      color: c.textSecondary,
    },
    filterTextActive: {
      color: c.white,
    },
  });
