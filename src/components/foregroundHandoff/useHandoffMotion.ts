import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, PanResponder, type GestureResponderHandlers } from 'react-native';
import { Motion } from '../../design-tokens/motion';
import { Spacing } from '../../design-tokens/spacing';
import { timingUnlessReduced } from '../../design-tokens/motionTiming';
import { claimsHandoffDrag, dismissesOnRelease, handoffDragOffset } from './handoffSwipe';

/** How the toast leaves, or returns from a short drag: quick (MOT-08). */
const handoffMove = (reduceMotion: boolean | null) => timingUnlessReduced(reduceMotion, Motion.fast);

interface HandoffMotionInput {
  /** What the toast shows; a new value is a new toast, which enters. `null` shows none. */
  content: unknown;
  /** useReduceMotionLive's reading: `null` while unknown. */
  reduceMotion: boolean | null;
  /** Drop the toast from the queue. Called once it has left. */
  dismiss: () => void;
}

interface HandoffMotion {
  /** opacity and translateY for the toast's Animated.View. */
  style: {
    opacity: Animated.Value;
    transform: { translateY: Animated.AnimatedAddition }[];
  };
  /** Spread on the toast: an upward swipe dismisses it (goodparts-jss, MOT-08). */
  panHandlers: GestureResponderHandlers;
  /** Slide the toast up and out, then dismiss it. At once under Reduce Motion. */
  leave: () => void;
}

/**
 * The foreground handoff toast's motion: it slides down in, slides up out when its time is up or
 * it is swiped away, and follows the finger while dragged. Timing curves only, no springs
 * (DESIGN.md). Under Reduce Motion, and while the setting is unknown, every move is instant.
 */
export function useHandoffMotion({ content, reduceMotion, dismiss }: HandoffMotionInput): HandoffMotion {
  const progress = useRef(new Animated.Value(0)).current;
  const drag = useRef(new Animated.Value(0)).current;
  const exit = useRef<Animated.CompositeAnimation | null>(null);
  // Read by the pan responder, which is built once.
  const latest = useRef({ reduceMotion, dismiss });
  latest.current = { reduceMotion, dismiss };

  // A new toast enters. A toast that goes away, even for a moment while the provider coalesces a
  // second completion, drops any exit under way: that exit's finish would otherwise dismiss the
  // queue the merged toast is about to show (goodparts-gdq). The entrance reads the setting from
  // the ref, so a live change does not replay it; the effect below handles that change.
  useEffect(() => {
    const leaving = exit.current;
    exit.current = null;
    leaving?.stop();
    if (!content) return;
    drag.setValue(0);
    const move = handoffMove(latest.current.reduceMotion);
    progress.setValue(move ? 0 : 1);
    if (!move) return;
    const entrance = Animated.timing(progress, {
      toValue: 1,
      duration: Motion.gentle,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    entrance.start();
    return () => entrance.stop();
  }, [content, progress, drag]);

  // Reduce Motion turned on (or unknown) while something moves: finish it at once. An exit
  // dismisses now; its timeout has already fired and will not come again, so stopping it would
  // leave the toast up for good (goodparts-gdq). A toast still entering or dragged shows in full.
  useEffect(() => {
    if (handoffMove(reduceMotion)) return;
    const leaving = exit.current;
    if (leaving) {
      exit.current = null;
      leaving.stop();
      latest.current.dismiss();
      return;
    }
    progress.setValue(1);
    drag.setValue(0);
  }, [reduceMotion, progress, drag]);

  const leave = useCallback(() => {
    const { reduceMotion: setting, dismiss: drop } = latest.current;
    const move = handoffMove(setting);
    if (!move) {
      drop();
      return;
    }
    exit.current?.stop();
    const animation = Animated.timing(progress, {
      toValue: 0,
      duration: move.duration,
      easing: Easing.in(Easing.cubic),
      useNativeDriver: true,
    });
    exit.current = animation;
    animation.start(({ finished }) => {
      if (finished && exit.current === animation) {
        exit.current = null;
        drop();
      }
    });
  }, [progress]);

  const settle = useCallback(() => {
    const move = handoffMove(latest.current.reduceMotion);
    if (!move) {
      drag.setValue(0);
      return;
    }
    Animated.timing(drag, {
      toValue: 0,
      duration: move.duration,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [drag]);

  const panHandlers = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => claimsHandoffDrag(g.dx, g.dy),
        onPanResponderMove: (_e, g) => drag.setValue(handoffDragOffset(g.dy)),
        onPanResponderRelease: (_e, g) => (dismissesOnRelease(g.dy, g.vy) ? leave() : settle()),
        onPanResponderTerminate: () => settle(),
      }).panHandlers,
    [drag, leave, settle],
  );

  const style = useMemo(
    () => ({
      opacity: progress,
      transform: [
        {
          translateY: Animated.add(
            progress.interpolate({ inputRange: [0, 1], outputRange: [-Spacing.xxl, 0] }),
            drag,
          ),
        },
      ],
    }),
    [progress, drag],
  );

  return { style, panHandlers, leave };
}
