// Pure re-export barrel — excluded from coverage (no executable statements).
// Logic lives in onboardingStepCopy.ts and onboardingCopySelectors.ts, both covered at 100%.
export {
  TOTAL_ONBOARDING_STEPS,
  STEP_COPY,
  HOW_IT_WORKS_STEPS,
  PERMISSION_ITEMS,
  FIRST_PART_FALLBACK_DOT,
  FIRST_PART_OPTIONS,
  type OnboardingStepCopy,
  type HowItWorksStep,
  type PermissionItem,
  type FirstPartOption,
} from './onboardingStepCopy';
export { copyForStep, skipOrDoneLabel } from './onboardingCopySelectors';
