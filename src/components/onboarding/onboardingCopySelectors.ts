import { STEP_COPY, OnboardingStepCopy } from './onboardingStepCopy';

/** Returns the copy object for a step index, or undefined if out of range. */
export function copyForStep(stepIndex: number): OnboardingStepCopy | undefined {
  return STEP_COPY[stepIndex];
}

/** The label for the skip / done button in the top bar. */
export function skipOrDoneLabel(stepIndex: number, totalSteps: number): string {
  return stepIndex === totalSteps - 1 ? 'Done' : 'Skip';
}
