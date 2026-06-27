import { StyleSheet, Text, TouchableOpacity } from 'react-native';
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
    >
      <GoodPartsIcon
        name={item.iconFillName as any}
        size={18}
        color={requesting ? colors.textMuted : colors.white}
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
      minHeight: 48,
      paddingHorizontal: 24,
      borderRadius: 14,
      backgroundColor: c.accent,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    buttonDisabled: {
      backgroundColor: c.surface,
    },
    buttonText: {
      fontSize: 15,
      fontWeight: '700',
      color: c.white,
    },
    buttonTextDisabled: {
      color: c.textMuted,
    },
  });
