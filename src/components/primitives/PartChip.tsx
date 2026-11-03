import { StyleSheet, Text, View } from 'react-native';
import { RoleKey } from '../../design-tokens/colors';
import { chipLabelColor } from '../../design-tokens/contrast';
import { Typography } from '../../design-tokens/typography';
import { Radius } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';

interface PartChipProps {
  role?: RoleKey;
  label?: string;
  tone?: string;
  compact?: boolean;
}

export function PartChip({ role = 'unknown', label, tone, compact = false }: PartChipProps) {
  // GOO-437: role colors resolve through the theme; the old module-scope ROLES
  // froze the light hues into dark mode. Own-property guarded (callers cast
  // arbitrary strings to RoleKey) so a prototype-member key can't leak a function.
  const { colors, roles } = useTheme();
  const roleInfo = Object.hasOwn(roles, role) ? roles[role] : roles.unknown;
  const chipTone = tone ?? roleInfo.color;
  // goodparts-0i1: the tone keeps the dot and the tint; the label is the same hue, darkened (or,
  // in dark, lifted) only as far as AA on that tint needs. A raw role hue as label text measured
  // 2.1-4.0:1 in light.
  const labelColor = chipLabelColor(chipTone, colors);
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
          { color: labelColor },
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
