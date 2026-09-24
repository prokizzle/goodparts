import { useEffect, useRef } from 'react';
import { AccessibilityInfo } from 'react-native';

/**
 * Speak `message` each time `active` turns true, and never for the value a screen mounts with:
 * a screen opened already in that state was not changed by anything the user just did. Seeded
 * with the current value, as useResetOnAccountChange is. For a state a change reveals, not a
 * status a tap raised (useBlockedStartAnnouncement speaks those). An explicit announcement rather
 * than a live region: `accessibilityLiveRegion` is Android-only, and speaks on mount too.
 */
export function useAnnounceOnEnter(active: boolean, message: string): void {
  const seen = useRef(active);
  useEffect(() => {
    if (seen.current === active) return;
    seen.current = active;
    if (active) AccessibilityInfo.announceForAccessibility(message);
  }, [active, message]);
}
