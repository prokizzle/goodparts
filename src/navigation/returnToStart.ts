/** The part of expo-router's router this needs. */
export interface StartRouter {
  canDismiss(): boolean;
  dismissAll(): void;
  replace(href: '/'): void;
}

/**
 * Opens the start route (`/`, which redirects to onboarding or the journal) as the only screen in
 * the root stack. After an account deletion, Settings sits on the root stack above `(tabs)`, and a
 * plain replace left the journal underneath onboarding, so Back or the iOS back gesture returned
 * to it with onboarding unfinished (Copilot on #1305, goodparts-auq). Dismissing first pops back to
 * the stack's first screen, which the replace then swaps out.
 */
export function returnToStart(router: StartRouter): void {
  if (router.canDismiss()) router.dismissAll();
  router.replace('/');
}
