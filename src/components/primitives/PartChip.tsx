import { StyleSheet, Text, View } from 'react-native';
import { RoleKey, ROLES } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { Radius } from '../../design-tokens/spacing';

interface PartChipProps {
  role?: RoleKey;
  label?: string;
  tone?: string;
  compact?: boolean;
}

export function PartChip({ role = 'unknown', label, tone, compact = false }: PartChipProps) {
  const roleInfo = ROLES[role] ?? ROLES.unknown;
  const chipTone = tone ?? roleInfo.color;
  return (
    <View
      style={[
        styles.partChip,
        compact && styles.partChipCompact,
        { backgroundColor: `${chipTone}24` },
      ]}
    >
      <View style={[styles.partChipDot, { backgroundColor: chipTone }]} />
      <Text
        style={[
          styles.partChipText,
          compact && styles.partChipTextCompact,
          { color: chipTone },
        ]}
      >
        {label ?? roleInfo.label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  partChip: {
    minHeight: 24,
    // Cap at the parent width (not a fixed 150) so a long label wraps inside the
    // pill instead of getting ellipsis-truncated — and never overflows the row.
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: Radius.pill,
  },
  partChipCompact: {
    minHeight: 22,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  partChipDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
  },
  partChipText: {
    flexShrink: 1,
    fontFamily: Typography.captionBold.fontFamily,
    fontSize: 12,
    fontWeight: '600',
  },
  partChipTextCompact: {
    fontSize: 11,
  },
});
