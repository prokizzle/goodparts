/** How long the animated splash is held on a first launch so the moment is seen. */
export const LAUNCH_SPLASH_MS = 1400;

let shown = false;

/**
 * Whether this showing of the index route is the launch: true the first time in this process,
 * false after. App lock remounts the root Stack on unlock, which starts it at index again
 * (GOO-1108); that pass only checks onboarding and must not replay the launch.
 */
export function takeFirstLaunchShowing(): boolean {
  if (shown) return false;
  shown = true;
  return true;
}

/**
 * How long to hold the splash before leaving the index route, or null while that cannot be
 * decided yet (goodparts-avw, MOT-01; Nick, 2026-11-03).
 *
 * Only a first launch for someone who has not finished onboarding holds it: that is where the
 * splash introduces the app. A returning person goes straight to Home, and so does anyone with
 * Reduce Motion on, who would only see a still splash for 1.4s. Until the Reduce Motion check
 * resolves (`null`), a hold that depends on it is undecided.
 */
export function launchSplashHoldMs(input: {
  firstShowing: boolean;
  onboardingComplete: boolean;
  reduceMotion: boolean | null;
}): number | null {
  if (!input.firstShowing || input.onboardingComplete) return 0;
  if (input.reduceMotion === null) return null;
  return input.reduceMotion ? 0 : LAUNCH_SPLASH_MS;
}
