/**
 * The onboarding step events (GOO-1102, decision 039): where in onboarding people stop. Each goes
 * through `trackFunnel`, so it is sent only with analytics consent `granted` and the account's
 * identify landed, and dropped otherwise. The analytics card is the third step, so nothing about
 * Welcome or the cloud card can be sent the first time through; that is the consent gate working.
 *
 * Every property is a closed enum: the step's place in the flow, a permission and its answer. What
 * the person picked on a step (a part, a focus) never leaves.
 */
import { trackFunnel } from './funnelMetrics';
import type { OnboardingPermission, OnboardingPermissionResult, OnboardingStep } from './posthogEvents';

/** What an onboarding permission row knows after an ask (permissionOutcome.ts's PermissionState). */
export type OnboardingPermissionOutcome = 'idle' | 'granted' | 'unavailable' | 'denied' | 'failed';

const PERMISSION_BY_ROW: readonly OnboardingPermission[] = ['microphone', 'notifications', 'app_lock'];

export function trackOnboardingStepViewed(step: OnboardingStep): void {
  void trackFunnel('onboarding_step_viewed', { step });
}

export function trackOnboardingStepCompleted(step: OnboardingStep): void {
  void trackFunnel('onboarding_step_completed', { step });
}

export function trackOnboardingSkipped(atStep: OnboardingStep): void {
  void trackFunnel('onboarding_skipped', { at_step: atStep });
}

/** How many of our own permission prompts are open (duringPermissionPrompt). */
let promptsOpen = 0;

/**
 * Runs `request`, one of onboarding's own permission prompts, and resolves or rejects as it does.
 * While it runs, the app going to the background is the system dialog, not the person leaving:
 * Android pauses the activity for a permission or biometric dialog, and React Native reports that
 * as AppState `background` (iOS reports `inactive`, which is never counted). So no
 * onboarding_exited is sent until it settles.
 */
export async function duringPermissionPrompt<T>(request: () => Promise<T>): Promise<T> {
  promptsOpen += 1;
  try {
    return await request();
  } finally {
    promptsOpen -= 1;
  }
}

/** The app went to the background on `atStep`. Not counted while our own prompt is open. */
export function trackOnboardingExited(atStep: OnboardingStep): void {
  if (promptsOpen > 0) return;
  void trackFunnel('onboarding_exited', { at_step: atStep });
}

/** A row's outcome as the event's result: a backed-out prompt (`idle`) is `dismissed`. */
export function permissionResultOf(outcome: OnboardingPermissionOutcome): OnboardingPermissionResult {
  return outcome === 'idle' ? 'dismissed' : outcome;
}

/**
 * The answer to the permission on row `row` of the onboarding permissions step (microphone,
 * notifications, app lock). A row index outside those three sends nothing.
 */
export function trackOnboardingPermissionResult(row: number, outcome: OnboardingPermissionOutcome): void {
  const permission = PERMISSION_BY_ROW[row];
  if (!permission) return;
  void trackFunnel('onboarding_permission_result', { permission, result: permissionResultOf(outcome) });
}
