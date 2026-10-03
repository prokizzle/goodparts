import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';
import { newDecisionsAnnouncement } from '../components/activity/needsYou/needsYouCopy';

/** Long enough for a realtime burst (several prompts per entry) to land as one message. */
export const DECISION_ANNOUNCE_DELAY_MS = 1500;

/**
 * Announces new "Needs you" decisions as they arrive (GOO-941), the activity button's only
 * spoken update. Deliberately not a live region on the top bar, which would read every
 * in-flight change. Only a rise is spoken; the count the store first loads with is the
 * baseline, not news, and nothing is said until `ready` (the store has applied a load). A store
 * reset (sign-out, account switch) clears the baseline, so the next account's first load is not
 * news either. A fall is never news and lowers the baseline at once, so a decision that arrives
 * just after one is settled is still announced.
 */
export function useDecisionArrivalAnnouncement(count: number, ready: boolean): void {
  const baseline = useRef<number | null>(null);
  useEffect(() => {
    if (!ready) {
      baseline.current = null;
      return;
    }
    const from = baseline.current;
    const message = from === null ? null : newDecisionsAnnouncement(from, count);
    if (!message) {
      baseline.current = count;
      return;
    }
    const timer = setTimeout(() => {
      baseline.current = count;
      AccessibilityInfo.announceForAccessibility(message);
    }, DECISION_ANNOUNCE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [count, ready]);
}
