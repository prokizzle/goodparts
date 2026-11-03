import { useEffect } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useReduceMotionLive } from '../../hooks/useReduceMotionLive';
import { Motion } from '../../design-tokens/motion';
import { timingUnlessReduced } from '../../design-tokens/motionTiming';
import { clampProgress } from './progressFillMotion';

interface ProgressFillProps {
  /** 0..1; anything outside is clamped. */
  progress: number;
  color: string;
  /** The fill's shape (height, radius). It spans its track; the progress scales it. */
  style?: StyleProp<ViewStyle>;
}

/**
 * A progress bar's fill that eases between values (goodparts-jss, MOT-09). It scales from the
 * leading edge instead of animating width, so the move runs on the UI thread without a layout
 * pass per frame. Under Reduce Motion it jumps straight to the value.
 */
export function ProgressFill({ progress, color, style }: ProgressFillProps) {
  const reduceMotion = useReduceMotionLive();
  const target = clampProgress(progress);
  const fill = useSharedValue(target);

  useEffect(() => {
    const transition = timingUnlessReduced(reduceMotion, Motion.gentle);
    fill.value = transition
      ? withTiming(target, { duration: transition.duration, easing: Easing.out(Easing.cubic) })
      : target;
  }, [target, reduceMotion, fill]);

  const scaled = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.value }] }));

  return (
    <Animated.View
      testID="progress-fill"
      pointerEvents="none"
      style={[style, styles.span, { backgroundColor: color }, scaled]}
    />
  );
}

const styles = StyleSheet.create({
  span: { width: '100%', transformOrigin: 'left' },
});
