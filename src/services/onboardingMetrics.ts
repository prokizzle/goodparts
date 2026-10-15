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
import { isPermissionPromptOpen } from './permissionPromptState';
import type { OnboardingPermission, OnboardingPermissionResult, OnboardingStep } from './posthogEvents';

/**
 * Runs one of onboarding's own permission prompts. While it runs, the app leaving `active` is the
 * system dialog, so no onboarding_exited is sent and App lock does not lock (permissionPromptState).
 */
export { duringPermissionPrompt } from './permissionPromptState';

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

/** The app went to the background on `atStep`. Not counted while our own prompt is open. */
export function trackOnboardingExited(atStep: OnboardingStep): void {
  if (isPermissionPromptOpen()) return;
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
