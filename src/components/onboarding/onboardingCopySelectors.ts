import { STEP_COPY, OnboardingStepCopy } from './onboardingStepCopy';
import type { ThemeColors } from '../../design-tokens/colors';

/**
 * Theme-resolved dot color for a first-part option's role label ('Manager', …).
 * The copy module keeps light-palette hex for its own contract; rendering goes through
 * the theme so the dots follow dark mode. Undefined for the role-less catch-all.
 */
export function firstPartDotColor(colors: ThemeColors, role: string): string | undefined {
  switch (role) {
    case 'Manager':
      return colors.manager;
    case 'Firefighter':
      return colors.firefighter;
    case 'Exile':
      return colors.exile;
    case 'Protector':
      return colors.protector;
    default:
      return undefined;
  }
}

/** Returns the copy object for a step index, or undefined if out of range. */
export function copyForStep(stepIndex: number): OnboardingStepCopy | undefined {
  return STEP_COPY[stepIndex];
}

/** The label for the skip / done button in the top bar. */
export function skipOrDoneLabel(stepIndex: number, totalSteps: number): string {
  return stepIndex === totalSteps - 1 ? 'Done' : 'Skip';
}
