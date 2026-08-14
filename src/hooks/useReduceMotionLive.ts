import { useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';

/** GOO-443: live Reduce Motion state for gating looping animations.
 *
 *  NOT Reanimated's useReducedMotion, deliberately. That one returns a value
 *  captured at app start and never re-renders when the setting changes; this
 *  subscribes to reduceMotionChanged and so responds live (first documented on
 *  ProcessingRing, now shared). Returns `null` until the async check resolves —
 *  callers gate loops on `=== false`, so a Reduce Motion user never sees a
 *  brief flash of motion during the first frames. */
export function useReduceMotionLive(): boolean | null {
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(null);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      // Initial value fills the gap ONLY while nothing newer arrived — a slow
      // resolve after a reduceMotionChanged event must not overwrite it.
      if (mounted) setReduceMotion((current) => (current === null ? v : current));
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);

  return reduceMotion;
}
