/**
 * Root Stack transitions that carry meaning (goodparts-avw).
 *
 * Kept out of app/_layout.tsx so they are typed and tested: app/ is outside the coverage gate.
 */
import type { NativeStackNavigationOptions } from 'expo-router';

/**
 * Home and onboarding replace the launch splash; they are not a step forward from it, so they
 * fade in rather than push from the right (MOT-02). 200ms reads as a settle, not a transition.
 */
export const LAUNCH_EXIT_OPTIONS: Readonly<NativeStackNavigationOptions> = {
  animation: 'fade',
  animationDuration: 200,
};

/**
 * The delete review rises from the bottom like a sheet but stays a pushed card, so its part and
 * person rows can push above it. A vertical gesture makes it leave the way it came: swiping down
 * dismisses it, and Back drops it down instead of sliding it right (MOT-03).
 */
export const DELETE_REVIEW_OPTIONS: Readonly<NativeStackNavigationOptions> = {
  animation: 'slide_from_bottom',
  gestureDirection: 'vertical',
};
