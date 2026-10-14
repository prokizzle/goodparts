// Pure re-export barrel — excluded from coverage (no executable statements).
// Logic lives in onboardingStepCopy.ts and onboardingCopySelectors.ts, both covered at 100%.
export {
  ONBOARDING_STEP_KEYS,
  TOTAL_ONBOARDING_STEPS,
  STEP_COPY,
  stepCopyFor,
  stepIndexOf,
  HOW_IT_WORKS_STEPS,
  PERMISSION_ITEMS,
  permissionItems,
  FIRST_PART_FALLBACK_DOT,
  FIRST_PART_OPTIONS,
  type OnboardingStepCopy,
  type OnboardingStepKey,
  type HowItWorksStep,
  type PermissionItem,
  type FirstPartOption,
} from './onboardingStepCopy';
export { copyForStep, skipOrDoneLabel } from './onboardingCopySelectors';
// The focus taxonomy is owned by promptGenerator (single source of truth); we
// re-export it here for onboarding UI ergonomics.
export { FOCUS_OPTIONS, type FocusKey, type FocusOption } from '../journal/promptGenerator';
