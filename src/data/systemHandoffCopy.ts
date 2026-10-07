/**
 * Copy for polarized system rows and the system-view Visit handoffs (GOO-955).
 *
 * NOT YET REVIEWED. This wording goes through the GOO-711 owner review, the same path as the
 * depth-consent control, before it ships. Until the enabling commit sets
 * SYSTEM_HANDOFF_COPY_REVIEWED to true, polarized rows and both handoffs stay hidden, so the
 * system view shows exactly what it shows today.
 */

/** Set by the enabling commit after the GOO-711 owner review. False hides everything below. */
export const SYSTEM_HANDOFF_COPY_REVIEWED = false;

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
