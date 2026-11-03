import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import { Motion } from '../../design-tokens/motion';
import { useTheme } from '../../theme/ThemeContext';
import { useReduceMotionLive } from '../../hooks/useReduceMotionLive';

interface ProcessingRingProps {
  /** Outer diameter — should be a few px larger than the wrapped control. */
  size?: number;
  color?: string;
}

/**
 * A partial-arc ring that spins around a control to signal background work.
 * Self-sources Reduce Motion (no prop threading) and falls back to a static
 * arc when it's enabled.
 */
export function ProcessingRing({ size = 46, color }: ProcessingRingProps) {
  const { colors } = useTheme();
  // GOO-438: the ring is the visible "work is happening" signal — a meaningful
  // graphic under WCAG 1.4.11 (3:1), and accent measured 2.37:1 on the light
  // background. Default to accentText; explicit `color` overrides stay honored.
  const ringColor = color ?? colors.accentText;
  const spin = useRef(new Animated.Value(0)).current;
  // GOO-443 extracted this component's live-subscription pattern (documented
  // here first: Reanimated's useReducedMotion is captured at app start) into
  // the shared hook — same semantics, null until known.
  const reduceMotion = useReduceMotionLive();

  useEffect(() => {
    // Only animate once the check confirms motion is allowed (false).
    if (reduceMotion !== false) return;
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: Motion.breathe,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [reduceMotion, spin]);

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.ring,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          marginTop: -size / 2,
          marginLeft: -size / 2,
          borderTopColor: ringColor,
          borderRightColor: ringColor,
          ...(reduceMotion === false ? { transform: [{ rotate }] } : {}),
        },
      ]}
    />
  );
}

const styles = StyleSheet.create({
  ring: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    borderWidth: 2,
    borderColor: 'transparent',
  },
});
