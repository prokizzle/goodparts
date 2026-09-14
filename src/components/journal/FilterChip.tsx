import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { HitTarget, Radius, Spacing, hitSlopToReach } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { FontFamilies } from '../../design-tokens/typography';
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
      hitSlop={CHIP_SLOP}
      style={[styles.filterChip, active && { backgroundColor: colors.primary, borderColor: colors.primary }]}
      activeOpacity={ActiveOpacity}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      {/* GOO-437: the active chip is a primary fill — light sage in dark mode —
          so dot + label use the palette's on-primary ink, not raw white. */}
      <View style={[styles.filterDot, { backgroundColor: active ? colors.textOnPrimary : resolvedTone }]} />
      <Text
        style={[styles.filterText, active && styles.filterTextActive]}
        numberOfLines={1}
        ellipsizeMode="tail"
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

// GOO-439: chip width is content-driven and credibly >= 44, so only the 36pt
// height needs slop (4pt top/bottom fits the rail's 8pt gaps).
const CHIP_SLOP = hitSlopToReach(HitTarget, 36);

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    filterChip: {
      minHeight: 36,
      maxWidth: 160,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.pill,
      backgroundColor: c.surfaceCard,
      borderWidth: 0.5,
      borderColor: c.hairline,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    filterDot: {
      width: 6,
      height: 6,
      borderRadius: 3,
    },
    filterText: {
      // GOO-502: a bare fontWeight falls back to the system font; pair it with
      // the loaded bold face (iOS still reads the weight).
      fontFamily: FontFamilies.sansBold,
      fontSize: 13,
      fontWeight: '700',
      color: c.textSecondary,
      // Shrink the label (not the whole chip) so long names ellipsize inside the
      // pill, keeping the dot + padding intact — matches PartChip's convention.
      flexShrink: 1,
    },
    filterTextActive: {
      color: c.textOnPrimary,
    },
  });
