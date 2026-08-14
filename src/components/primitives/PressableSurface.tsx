import { ReactNode } from 'react';
import { Pressable, View, type AccessibilityState, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { pressableSurfaceStyle, restingSurfaceStyle } from './pressableSurfaceStyle';

interface PressableSurfaceProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  elevated?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityState?: AccessibilityState;
}

export function PressableSurface({
  children,
  style,
  elevated = true,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
}: PressableSurfaceProps) {
  const { colors } = useTheme();

  if (!onPress) {
    return <View style={restingSurfaceStyle(colors, style, elevated)}>{children}</View>;
  }

  // GOO-440: pressed state lives in pressableSurfaceStyle — a fill change,
  // guard-tested against the surfacePressed token. See that module for why.
  return (
    <Pressable
      onPress={onPress}
      style={pressableSurfaceStyle(colors, style, elevated)}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={accessibilityState}
      accessibilityRole="button"
    >
      {children}
    </Pressable>
  );
}
