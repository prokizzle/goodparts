import { useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';

const SWEEP_DURATION_MS = 3000;

export function SweepShimmer() {
  const translateX = useRef(new Animated.Value(-1)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.timing(translateX, {
        toValue: 2,
        duration: SWEEP_DURATION_MS,
        useNativeDriver: true,
      })
    );
    anim.start();
    return () => anim.stop();
  }, [translateX]);

  return (
    <Animated.View
      style={[
        styles.sweep,
        {
          transform: [
            {
              translateX: translateX.interpolate({
                inputRange: [-1, 2],
                outputRange: [-400, 400],
              }),
            },
          ],
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  sweep: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: 120,
    backgroundColor: 'rgba(196,149,106,0.12)',
  },
});
