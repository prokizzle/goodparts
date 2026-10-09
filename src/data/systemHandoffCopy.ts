/**
 * Copy for polarized system rows and the system-view Visit handoffs (GOO-955).
 *
 * REVIEWED: Nick approved this wording on 2026-10-07 through the GOO-711 owner review, the same
 * path as the depth-consent control, not by a clinician (GOO-979 comment). A change to any string
 * here needs that review again before it ships. Setting SYSTEM_HANDOFF_COPY_REVIEWED to false
 * hides polarized rows and both handoffs, so the system view shows supportive edges alone.
 */

/** Nick's GOO-711 owner review, 2026-10-07. False hides everything below. */
export const SYSTEM_HANDOFF_COPY_REVIEWED = true;

export const SYSTEM_HANDOFF_COPY = {
  polarizedGroup: 'Pulling in different directions',
  polarizedSentence: (a: string, b: string) => `${a} and ${b} seem to pull in different directions.`,
  protectorFirstAction: (protector: string) => `Visit ${protector} first`,
  protectorFirstOpener: (protector: string, guarded: string) =>
    `${protector} may be looking out for ${guarded}. You can get to know ${protector} first.`,
  protectedOffer: (guarded: string) => `Visit ${guarded} too?`,
  bothSidesAction: 'Hear both sides',
  sideWants: (side: string) => `What does ${side} want for you?`,
  sideFears: (side: string, other: string) => `What is ${side} afraid would happen if ${other} got its way?`,
  bothSidesNote: 'Anything you want to remember about these two? This is optional.',
} as const;
