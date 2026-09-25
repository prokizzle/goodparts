import * as Sentry from '@sentry/react-native';
import { useEffect, useState } from 'react';

/** Local TTF loads take tens to hundreds of milliseconds, even on a slow Android cold start. */
export const FONT_LOAD_TIMEOUT_MS = 4_000;

/**
 * Whether the root layout may render, given `useFonts`' result (GOO-549).
 *
 * The layout holds the native splash and renders nothing until the fonts settle, and
 * `useFonts` has no timeout of its own. A font load that hangs rather than errors, as an OTA
 * whose font asset never finished downloading can, would leave the user on the launch image
 * with no way forward. So the gate also opens after FONT_LOAD_TIMEOUT_MS, and the app renders
 * with system fonts.
 *
 * Once open it stays open: the tree mounts once, and fonts that arrive late are not a reason
 * to remount it.
 */
export function useFontGate(
  fontsLoaded: boolean,
  fontError: Error | null,
  timeoutMs: number = FONT_LOAD_TIMEOUT_MS,
): boolean {
  const settled = fontsLoaded || fontError !== null;
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (settled) return;
    const timer = setTimeout(() => setTimedOut(true), timeoutMs);
    return () => clearTimeout(timer);
  }, [settled, timeoutMs]);

  // Reported from the render that opened the gate, not from the timer. The timer can come due
  // after the fonts' render but before the cleanup above clears it, and that render is the
  // whole app mounting, so a slow cold start would otherwise report fonts that did load.
  const openedByTimeout = timedOut && !settled;
  useEffect(() => {
    if (!openedByTimeout) return;
    Sentry.captureMessage('Fonts did not load in time', {
      level: 'warning',
      fingerprint: ['font-load-timeout'],
      extra: { timeout_ms: timeoutMs },
    });
  }, [openedByTimeout, timeoutMs]);

  return settled || timedOut;
}
