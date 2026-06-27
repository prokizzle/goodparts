import { ReactNode } from 'react';
import { StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

interface PressableSurfaceProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  elevated?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}

export function PressableSurface({
  children,
  style,
  elevated = true,
  onPress,
  accessibilityLabel,
}: PressableSurfaceProps) {
  const { colors } = useTheme();
  const surfaceStyle = [
    styles.surfaceCard,
    { backgroundColor: colors.surfaceCard, borderColor: colors.hairline },
    elevated && styles.surfaceCardElevated,
    style,
  ];

  if (!onPress) {
    return <View style={surfaceStyle}>{children}</View>;
  }

  return (
    <TouchableOpacity
      onPress={onPress}
      style={surfaceStyle}
      activeOpacity={0.74}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
    >
      {children}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  surfaceCard: {
    borderRadius: 16,
    borderWidth: 0.5,
  },
  surfaceCardElevated: {
    shadowColor: '#2e3b2a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
});
