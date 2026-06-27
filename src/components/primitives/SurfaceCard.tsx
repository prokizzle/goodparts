import { ReactNode } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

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
