import { useCallback, useEffect, useRef, useState } from 'react';
import { Motion } from '../../design-tokens/motion';
import { timingUnlessReduced } from '../../design-tokens/motionTiming';
import { useReduceMotionLive } from '../../hooks/useReduceMotionLive';

interface CardExit<Args extends unknown[]> {
  /** The exit under way, or null while the card stays. */
  leaving: { duration: number } | null;
  /** Start the card's exit; its dismiss runs with these arguments once the exit ends, or at once
   *  under Reduce Motion. */
  leave: (...args: Args) => void;
}

/**
 * A home card's exit (goodparts-jss, MOT-07). Cards entered softly and left in one frame, and
 * every card below jumped up. Now a dismissed card fades and folds its space on the standard
 * transition, and its dismiss handler runs when that ends, so the cards below close the gap
 * instead of jumping. Under Reduce Motion, and while the setting is unknown, it goes at once.
 */
export function useCardExit<Args extends unknown[]>(onDismiss: (...args: Args) => void): CardExit<Args> {
  const reduceMotion = useReduceMotionLive();
  const [leaving, setLeaving] = useState<CardExit<Args>['leaving']>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The handler of the latest render, read when the exit ends.
  const latest = useRef(onDismiss);
  latest.current = onDismiss;

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const leave = useCallback(
    (...args: Args) => {
      // A second tap while the card is leaving does not dismiss it twice.
      if (timer.current) return;
      const exit = timingUnlessReduced(reduceMotion, Motion.gentle);
      if (!exit) {
        latest.current(...args);
        return;
      }
      setLeaving(exit);
      timer.current = setTimeout(() => {
        timer.current = null;
        latest.current(...args);
        // A card its dismiss did not remove (a retire that failed) unfolds again, rather than
        // staying on screen at no height.
        setLeaving(null);
      }, exit.duration);
    },
    [reduceMotion],
  );

  return { leaving, leave };
}
