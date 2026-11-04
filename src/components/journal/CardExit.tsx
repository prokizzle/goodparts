import { useEffect, type ReactNode } from 'react';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useCardExit } from './useCardExit';

interface CardExitProps<Args extends unknown[]> {
  /** The card's own dismiss. It runs, with what the card passed, once the card has folded away. */
  onDismiss: (...args: Args) => void;
  /** The card, given the `leave` to call in place of its dismiss. */
  children: (leave: (...args: Args) => void) => ReactNode;
}

/**
 * Wraps a dismissible home card so it leaves the way it came (goodparts-jss, MOT-07): it fades
 * and its height folds to nothing, so the cards below slide up into its place. Height, not a
 * Reanimated layout animation on every sibling: the wrapper is the only thing that changes, so
 * the rest of the feed is untouched. Timing curves only (DESIGN.md: no springs).
 */
export function CardExit<Args extends unknown[]>({ onDismiss, children }: CardExitProps<Args>) {
  const { leaving, leave } = useCardExit(onDismiss);
  const height = useSharedValue(0);
  const remaining = useSharedValue(1);

  useEffect(() => {
    if (!leaving) {
      // A card its dismiss left in place (a retire that failed) unfolds: the next exit starts
      // from full, not already folded (goodparts-gdq).
      remaining.value = 1;
      return;
    }
    remaining.value = withTiming(0, { duration: leaving.duration, easing: Easing.in(Easing.cubic) });
  }, [leaving, remaining]);

  // Explicit values while the card stays: dropping a key from an animated style does not undo
  // what Reanimated last wrote, so `{}` left a card that stayed at no height and no opacity.
  const folding = useAnimatedStyle(() =>
    leaving
      ? { height: height.value * remaining.value, opacity: remaining.value, overflow: 'hidden' }
      : { height: 'auto', opacity: 1, overflow: 'visible' },
  );

  return (
    <Animated.View
      testID="card-exit"
      onLayout={(e) => {
        // Measured while the card stays; once it is leaving, the fold drives the height.
        if (!leaving) height.value = e.nativeEvent.layout.height;
      }}
      style={folding}
    >
      {children(leave)}
    </Animated.View>
  );
}
