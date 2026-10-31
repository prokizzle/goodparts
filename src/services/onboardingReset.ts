import { clearFirstCompletionSeen } from './firstCompletionSeen';
import { clearOnboardingProfile } from './onboardingProfile';
import { clearOnboardingProgress } from './onboardingProgress';
import { clearOnboardingComplete } from './onboardingState';

/**
 * Forgets everything this device kept from the deleted account's onboarding (goodparts-auq): the
 * finished flag, the saved step (GOO-1108), the answers and the first-completion handoff. The app
 * then opens onboarding, and the fresh account goes through it like a new install.
 *
 * Device preferences stay: appearance, App lock, read-aloud, eyes-closed recording, reminders and
 * the transcription choice describe the device or the person holding it, not the deleted account.
 *
 * Each key is cleared on its own, so one failed write does not keep the others. Never rejects: the
 * account is already gone when this runs.
 */
export async function forgetOnboarding(): Promise<void> {
  await Promise.allSettled([
    clearOnboardingComplete(),
    clearOnboardingProgress(),
    clearOnboardingProfile(),
    clearFirstCompletionSeen(),
  ]);
}
