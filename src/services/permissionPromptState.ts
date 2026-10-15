/**
 * Whether one of the app's own system permission dialogs is open: the microphone and notification
 * requests and the biometric prompt. The dialog takes the app out of `active` (iOS reports
 * `inactive`, Android pauses the activity and React Native reports `background`), and that is the
 * dialog, not the person leaving. Two readers need to know:
 * - onboardingMetrics, so no `onboarding_exited` is sent for it (GOO-1102);
 * - AppLockGate, so it does not lock behind the dialog (GOO-1108). The Face ID prompt that turns
 *   App lock on, asked again once the lock was already on, locked the app and unmounted onboarding.
 *
 * Wrap only the dialog call itself, never the work after it, and a prompt counts as open for
 * PROMPT_SKIP_DEADLINE_MS at most: a request that never settles must not hold the lock off.
 */
export const PROMPT_SKIP_DEADLINE_MS = 60_000;

const openSince = new Map<number, number>();
let nextPromptId = 0;

/** Runs `request`, one system permission dialog, and resolves or rejects as it does. */
export async function duringPermissionPrompt<T>(request: () => Promise<T>): Promise<T> {
  const id = nextPromptId++;
  openSince.set(id, Date.now());
  try {
    return await request();
  } finally {
    openSince.delete(id);
  }
}

export function isPermissionPromptOpen(now: number = Date.now()): boolean {
  for (const since of openSince.values()) {
    if (now - since < PROMPT_SKIP_DEADLINE_MS) return true;
  }
  return false;
}
