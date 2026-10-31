import { useEffect, useRef, type ReactNode } from 'react';
import { Animated, Easing } from 'react-native';
import { cardEntrance, type CardEntrance as EntrancePlan } from './cardEntranceMotion';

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
 *
 * While held, the card is invisible, so it takes no taps and no screen-reader focus.
 */
export function CardEntrance({ slot, reduceMotion, ready, children }: CardEntranceProps) {
  const progress = useRef(new Animated.Value(0)).current;
  // Locked when the entrance starts: a slot or setting change mid-move does not restart or
  // reshape a 220ms move.
  const started = useRef<{ plan: EntrancePlan; run: Animated.CompositeAnimation } | null>(null);
  // Until then the latest props decide, since a card arriving during the hold (an insight, a
  // loaded prompt) moves every card below it down a slot.
  const plan = started.current?.plan ?? cardEntrance(slot, reduceMotion);

  useEffect(() => {
    if (!ready || started.current) return;
    const run = Animated.timing(progress, {
      toValue: 1,
      delay: plan.delay,
      duration: plan.duration,
      easing: SETTLE,
      useNativeDriver: true,
    });
    started.current = { plan, run };
    run.start();
  }, [plan, progress, ready]);
  // Unmounted mid-entrance: stop the native animation with the view.
  useEffect(() => () => started.current?.run.stop(), []);

  const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [plan.rise, 0] });
  return (
    <Animated.View
      style={{ opacity: progress, transform: [{ translateY }] }}
      pointerEvents={ready ? 'auto' : 'none'}
      accessibilityElementsHidden={!ready}
      importantForAccessibility={ready ? 'auto' : 'no-hide-descendants'}
    >
      {children}
    </Animated.View>
  );
}
