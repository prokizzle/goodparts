import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing } from 'react-native';
import { cardEntrance } from './cardEntranceMotion';

export interface CardEntranceProps {
  /** The card's place from the top among home's cards (cardEntranceMotion.ts). */
  slot: number;
  /** entranceReduceMotion(): never null, so a cold start decides on its first frame. */
  reduceMotion: boolean;
  /** useScreenEntered(): held hidden until the screen has slid in, so the entrance is seen. */
  ready: boolean;
  children: ReactNode;
}

// A confident arrival that settles, not a bounce: DESIGN.md allows no springs.
const SETTLE = Easing.bezier(0.16, 1, 0.3, 1);

/**
 * A home card's entrance (goodparts-5gj): it fades in and drifts up into place once, when it
 * mounts, or once the screen has finished sliding in if it mounted during the push. Re-renders
 * and tab returns keep the card mounted, so they never replay it; a card the screen keys anew (a
 * new prompt, entry or insight) mounts again and arrives the same way.
 */
export function CardEntrance({ slot, reduceMotion, ready, children }: CardEntranceProps) {
  // Decided at mount: a setting change mid-entrance does not restart or reshape a 220ms move.
  const plan = useRef(cardEntrance(slot, reduceMotion)).current;
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!ready) return undefined;
    const run = Animated.timing(progress, {
      toValue: 1,
      delay: plan.delay,
      duration: plan.duration,
      easing: SETTLE,
      useNativeDriver: true,
    });
    run.start();
    // Unmounted mid-entrance: stop the native animation with the view.
    return () => run.stop();
  }, [plan, progress, ready]);

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [plan.rise, 0] });
  return <Animated.View style={{ opacity: progress, transform: [{ translateY }] }}>{children}</Animated.View>;
}
