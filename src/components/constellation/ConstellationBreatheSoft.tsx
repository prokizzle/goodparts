import { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';

const BREATHE_HALF_CYCLE_MS = 2000;

interface Props {
  size: number;
  reduceMotion: boolean;
}

export function ConstellationBreatheSoft({ size, reduceMotion }: Props) {
  const { colors } = useTheme();
  const opacity = useRef(new Animated.Value(0.25)).current;
  useEffect(() => {
    if (reduceMotion) {
      opacity.setValue(0.25);
      return;
    }
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.4, duration: BREATHE_HALF_CYCLE_MS, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.25, duration: BREATHE_HALF_CYCLE_MS, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => {
      anim.stop();
      opacity.setValue(0.25);
    };
  }, [reduceMotion, opacity]);

  return (
    <Animated.View
      style={[
        styles.breatheSoft,
        // Theme accent at 25% (0x40), not the light-palette literal.
        { width: size, height: size, borderRadius: size / 2, opacity, backgroundColor: `${colors.accent}40` },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  breatheSoft: {
    position: 'absolute',
  },
});
