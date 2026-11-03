import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import type { PermissionItem } from './permissionsCopy';

interface Props {
  item: PermissionItem;
  requesting: boolean;
  opensSettings?: boolean;
  onPress: () => void;
}

/**
 * The button that precedes the SYSTEM microphone alert on the recording gate.
 *
 * It says "Continue" rather than "Allow" or "Enable" for the same reason as the onboarding
 * rows: Guideline 5.1.1(iv) reads a custom button mirroring the alert's affirmative as
 * directing the user's answer, and build 1.0 (73) was rejected for that control. `onPress`
 * reaches requestRecordingPermissionsAsync while the OS can ask. Once it cannot,
 * the same row becomes an explicit "Open Settings" link.
 */
export function PermissionsActionRow({ item, requesting, onPress, opensSettings = false }: Props) {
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
        // GOO-437, goodparts-0i1: textOnAccent, the ink that clears AA on the accent fill in both palettes.
        color={requesting ? colors.textMuted : colors.textOnAccent}
      />
      <Text style={[styles.buttonText, requesting && styles.buttonTextDisabled]}>
        {requesting ? 'One moment…' : opensSettings ? 'Open Settings' : 'Continue'}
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
      color: c.textOnAccent,
    },
    buttonTextDisabled: {
      color: c.textMuted,
    },
  });
