import { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';

const BREATHE_HALF_CYCLE_MS = 2000;

interface Props {
  size: number;
  reduceMotion: boolean;
}

export function ConstellationBreatheSoft({ size, reduceMotion }: Props) {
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
        { width: size, height: size, borderRadius: size / 2, opacity },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  breatheSoft: {
    position: 'absolute',
    backgroundColor: 'rgba(196,149,106,0.25)',
  },
});
