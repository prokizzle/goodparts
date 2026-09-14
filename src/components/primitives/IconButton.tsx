import { ReactNode } from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget } from '../../design-tokens/spacing';
import { GoodPartsIcon, GoodPartsIconName } from '../GoodPartsIcon';

interface IconButtonProps {
  icon: GoodPartsIconName;
  onPress: () => void;
  label: string;
  tone?: string;
  children?: ReactNode;
  /** Set only by controls that expand something in place, so VoiceOver announces the state. */
  expanded?: boolean;
}

export function IconButton({
  icon,
  onPress,
  label,
  tone,
  children,
  expanded,
}: IconButtonProps) {
  const { colors } = useTheme();
  return (
    <TouchableOpacity
      onPress={onPress}
      // GOO-437: the disc is surfaceCard at 66% alpha ('a8'), not raw white — in
      // dark the old rgba(255,255,255,0.66) made a near-white disc whose icon sat
      // at 1.17:1. surfaceCard keeps the light rendering byte-equivalent
      // (#ffffff @ .66 over the same canvas) and in dark lands the disc ~3.3 L*
      // above the background with the hairline border carrying the edge, per
      // GOO-436's dark-elevation rule; the textSecondary icon reads at 6.3:1.
      // (Hex-concat alpha assumes 6-digit surface tokens — true of both palettes.)
      style={[styles.iconButton, { backgroundColor: `${colors.surfaceCard}a8`, borderColor: colors.hairline }]}
      activeOpacity={0.7}
      accessibilityLabel={label}
      accessibilityRole="button"
      accessibilityState={expanded === undefined ? undefined : { expanded }}
    >
      <GoodPartsIcon name={icon} size={17} color={tone ?? colors.textSecondary} />
      {children}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  iconButton: {
    position: 'relative',
    width: HitTarget,
    height: HitTarget,
    borderRadius: HitTarget / 2,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0.5,
  },
});
