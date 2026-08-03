import { ReactNode } from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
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
      style={[styles.iconButton, { borderColor: colors.hairline }]}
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
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(255,255,255,0.66)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0.5,
  },
});
