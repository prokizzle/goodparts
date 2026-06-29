import { ReactNode } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Shadow } from '../../design-tokens/spacing';

interface SurfaceCardProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  elevated?: boolean;
}

export function SurfaceCard({ children, style, elevated = true }: SurfaceCardProps) {
  const { colors } = useTheme();
  return (
    <View
      style={[
        styles.surfaceCard,
        { backgroundColor: colors.surfaceCard, borderColor: colors.hairline },
        elevated && styles.surfaceCardElevated,
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  surfaceCard: {
    borderRadius: Radius.lg,
    borderWidth: 0.5,
  },
  surfaceCardElevated: { ...Shadow.cardWarm },
});
