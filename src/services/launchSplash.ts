/** How long the animated splash is held at launch so the moment is seen. */
export const LAUNCH_SPLASH_MS = 1400;

let held = false;

/**
 * The splash hold for this showing of the index route: the full hold the first time in this
 * process, none after. App lock remounts the root Stack on unlock, which starts it at index again
 * (GOO-1108); that pass only checks onboarding and must not replay the launch.
 */
export function takeLaunchSplashMs(): number {
  if (held) return 0;
  held = true;
  return LAUNCH_SPLASH_MS;
}
