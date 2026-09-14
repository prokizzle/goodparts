import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import type { PermissionItem } from './permissionsCopy';

interface Props {
  item: PermissionItem;
  requesting: boolean;
  onPress: () => void;
}

export function PermissionsActionRow({ item, requesting, onPress }: Props) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <TouchableOpacity
      style={[styles.button, requesting && styles.buttonDisabled]}
      onPress={onPress}
      disabled={requesting}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityState={{ disabled: requesting, busy: requesting }}
    >
      <GoodPartsIcon
        name={item.iconFillName as any}
        size={18}
        // GOO-437: on-accent ink — flips with the palette (white was 2.17:1 in dark).
        color={requesting ? colors.textMuted : colors.textOnPrimary}
      />
      <Text style={[styles.buttonText, requesting && styles.buttonTextDisabled]}>
        {requesting ? 'Opening settings...' : 'Enable microphone'}
      </Text>
    </TouchableOpacity>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    button: {
      minHeight: HitTarget,
      paddingHorizontal: Spacing.xxl,
      borderRadius: Radius.lg,
      backgroundColor: c.accent,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    buttonDisabled: {
      backgroundColor: c.surface,
    },
    buttonText: {
      fontFamily: FontFamilies.sansBold,
      fontSize: 15,
      fontWeight: '700',
      color: c.textOnPrimary,
    },
    buttonTextDisabled: {
      color: c.textMuted,
    },
  });
