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
/** The last reading any mount saw (goodparts-gdq). A component mounted later, such as the
 *  pending-take peek after Stop, starts from it instead of from null, so it does not skip its
 *  entrance while its own check is in flight. Before the first answer it is still null.
 *  It is only trusted while some mount is subscribed: once the last one leaves (the app lock
 *  unmounts every consumer) no change event can reach it, so it is dropped, and the next mount
 *  starts from null again rather than from a reading that may have gone stale. A remount in the
 *  same commit counts as staying. */
let lastKnown: boolean | null = null;
let subscribers = 0;

export function useReduceMotionLive(): boolean | null {
  const [reduceMotion, setReduceMotion] = useState<boolean | null>(lastKnown);

  useEffect(() => {
    let mounted = true;
    let changed = false;
    subscribers += 1;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => {
      // The initial answer fills in ONLY while nothing newer arrived: a slow resolve after a
      // reduceMotionChanged event must not overwrite it.
      if (!mounted || changed) return;
      lastKnown = v;
      setReduceMotion(v);
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v: boolean) => {
      changed = true;
      lastKnown = v;
      setReduceMotion(v);
    });
    return () => {
      mounted = false;
      sub.remove();
      subscribers -= 1;
      // Checked after the commit: a swap of the root or StrictMode's re-run unmounts and
      // remounts in one synchronous pass, and must keep the reading; the app lock does not.
      queueMicrotask(() => {
        if (subscribers === 0) lastKnown = null;
      });
    };
  }, []);

  return reduceMotion;
}
