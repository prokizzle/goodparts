import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { GoodPartsIcon } from '../GoodPartsIcon';
import type { PermissionItem } from './permissionsCopy';

interface Props {
  item: PermissionItem;
  requesting: boolean;
  onPress: () => void;
}

export function PermissionsActionRow({ item, requesting, onPress }: Props) {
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
        color={requesting ? Colors.textMuted : Colors.white}
      />
      <Text style={[styles.buttonText, requesting && styles.buttonTextDisabled]}>
        {requesting ? 'Opening settings...' : 'Enable microphone'}
      </Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: 24,
    borderRadius: 14,
    backgroundColor: Colors.accent,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  buttonDisabled: {
    backgroundColor: Colors.surface,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.white,
  },
  buttonTextDisabled: {
    color: Colors.textMuted,
  },
});
