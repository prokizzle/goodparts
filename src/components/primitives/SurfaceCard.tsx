import { ReactNode } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Colors } from '../../design-tokens/colors';

interface SurfaceCardProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  elevated?: boolean;
}

export function SurfaceCard({ children, style, elevated = true }: SurfaceCardProps) {
  return (
    <View style={[styles.surfaceCard, elevated && styles.surfaceCardElevated, style]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  surfaceCard: {
    borderRadius: 16,
    backgroundColor: Colors.surfaceCard,
    borderWidth: 0.5,
    borderColor: Colors.hairline,
  },
  surfaceCardElevated: {
    shadowColor: '#2e3b2a',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 2,
  },
});
