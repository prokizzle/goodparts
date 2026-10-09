/**
 * Draft copy for the both-sides screen and the "too blended" offer (GOO-979).
 *
 * REVIEWED: Nick approved these strings on 2026-10-08 (GOO-711 owner path). A change to any of
 * them needs that review again before it ships. Setting SYSTEM_BOTH_SIDES_COPY_REVIEWED to false
 * hides the both-sides screen and the too-blended offer, whatever SYSTEM_HANDOFF_COPY_REVIEWED
 * says. The prompts on the both-sides screen live in systemHandoffCopy.ts.
 */

/** Nick's owner review, 2026-10-08. False hides everything below. */
export const SYSTEM_BOTH_SIDES_COPY_REVIEWED = true;

export const SYSTEM_BOTH_SIDES_COPY = {
  title: 'Hear both sides',
  next: 'Next',
  done: 'Done',
  tooBlended: 'I’m too blended right now',
} as const;
