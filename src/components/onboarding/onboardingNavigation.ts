/** Pure step-navigation helpers for the onboarding flow. No React dependency. */

import { ONBOARDING_STEP_KEYS, TOTAL_ONBOARDING_STEPS, stepIndexOf, type OnboardingStepKey } from './onboardingStepCopy';

/** Returns the next step index, clamped to the last valid step. */
export function nextStep(current: number, total: number = TOTAL_ONBOARDING_STEPS): number {
  return Math.min(current + 1, total - 1);
}

/** Returns the previous step index, clamped to zero. */
export function prevStep(current: number): number {
  return Math.max(current - 1, 0);
}

/** Returns true when the current step is the last step. */
export function isLastStep(current: number, total: number = TOTAL_ONBOARDING_STEPS): boolean {
  return current === total - 1;
}

/** Returns true when navigation forward should advance to complete, not to a new step. */
export function shouldComplete(current: number, total: number = TOTAL_ONBOARDING_STEPS): boolean {
  return current >= total - 1;
}

/** Returns true when the back button should be shown (not on the first step). */
export function canGoBack(current: number): boolean {
  return current > 0;
}

/** Returns the number of progress dots visible (all steps after the welcome step). */
export function dotCount(total: number = TOTAL_ONBOARDING_STEPS): number {
  return total - 1;
}

/** Returns the active dot index relative to the dot row (step - 1). */
export function activeDotIndex(current: number): number {
  return current - 1;
}

/**
 * Whether the top bar offers Skip (GOO-1102): only after both consent cards are answered. Welcome
 * and the cards have no Skip, so no route ends onboarding without passing them.
 */
export function canSkip(current: number): boolean {
  return current > stepIndexOf('analytics_consent');
}

/** The step key at an index, clamped into the flow. */
export function stepKeyAt(current: number): OnboardingStepKey {
  const last = ONBOARDING_STEP_KEYS.length - 1;
  return ONBOARDING_STEP_KEYS[Math.min(Math.max(current, 0), last)];
}
