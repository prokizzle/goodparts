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

/**
 * The app's sheets as native form sheets (goodparts-i4h, HIG-10, MOT-05): they rise from the
 * bottom, show a grabber, settle at their detents and close on a swipe down. They used to be
 * transparent Modals that faded in place.
 */
const FORM_SHEET_BASE: Readonly<NativeStackNavigationOptions> = {
  presentation: 'formSheet',
  sheetGrabberVisible: true,
  sheetCornerRadius: 24,
};

/** "More ways to begin": a few rows, so the sheet is as tall as they are. */
export const MORE_WAYS_SHEET_OPTIONS: Readonly<NativeStackNavigationOptions> = {
  ...FORM_SHEET_BASE,
  sheetAllowedDetents: 'fitToContents',
};

/**
 * The relationship picker: ten options and a text field. It opens at 60% and drags to full
 * height, which is also where it goes while the keyboard is up.
 */
export const RELATIONSHIP_SHEET_OPTIONS: Readonly<NativeStackNavigationOptions> = {
  ...FORM_SHEET_BASE,
  sheetAllowedDetents: [0.6, 1],
  sheetExpandsWhenScrolledToEdge: true,
};
