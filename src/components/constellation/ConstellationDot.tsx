import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';

const DOT_BASE_HALF_CYCLE_MS = 800;
const DOT_STAGGER_MS = 400;

interface Props {
  index: number;
  total: number;
  colour: string;
  size: number;
  reduceMotion: boolean;
}

export const ConstellationDot = React.memo(function ConstellationDot({
  index,
  total,
  colour,
  size,
  reduceMotion,
}: Props) {
  const radius = total === 1 ? 0 : size * 0.28;
  const angle = (index / total) * Math.PI * 2 - Math.PI / 2;
  const x = size / 2 + Math.cos(angle) * radius - 5;
  const y = size / 2 + Math.sin(angle) * radius - 5;

  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (reduceMotion) {
      scale.setValue(1);
      return;
    }
    const halfCycle = DOT_BASE_HALF_CYCLE_MS + index * DOT_STAGGER_MS;
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.3, duration: halfCycle, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: halfCycle, useNativeDriver: true }),
      ])
    );
    anim.start();
    return () => {
      anim.stop();
      scale.setValue(1);
    };
  }, [reduceMotion, index, scale]);

  return (
    <Animated.View
      style={[
        styles.dot,
        {
          left: x,
          top: y,
          backgroundColor: colour,
          transform: [{ scale }],
          shadowColor: colour,
          shadowOffset: { width: 0, height: 0 },
          shadowOpacity: 0.13,
          shadowRadius: 3,
        },
      ]}
    />
  );
});

const styles = StyleSheet.create({
  dot: {
    position: 'absolute',
    width: 10,
    height: 10,
    borderRadius: 5,
  },
});
