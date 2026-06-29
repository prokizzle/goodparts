import { ReactNode } from 'react';
import { StyleProp, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Shadow } from '../../design-tokens/spacing';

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
    borderRadius: Radius.lg,
    borderWidth: 0.5,
  },
  surfaceCardElevated: { ...Shadow.cardWarm },
});
