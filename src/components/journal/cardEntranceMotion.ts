import { Motion } from '../../design-tokens/motion';
import { Spacing } from '../../design-tokens/spacing';

/** How far a home card drifts up as it arrives: the completion card's rise. */
export const CARD_ENTRANCE_RISE = Spacing.sm;
/** The gap between one card's start and the next, top to bottom. */
export const CARD_ENTRANCE_STEP_MS = 40;
/** Cards past this slot start with the last one, so a long list never waits on its tail. */
export const CARD_ENTRANCE_MAX_SLOT = 5;

export interface CardEntrance {
  /** Milliseconds before the card starts. */
  delay: number;
  duration: number;
  /** Points the card starts below its place; 0 is a fade only. */
  rise: number;
}

/**
 * The entrance of one home card (goodparts-5gj). `slot` is its place from the top among the cards
 * on screen, so a first mount reads top to bottom. A card that arrives later mounts alone and
 * gets the same treatment at its own slot.
 *
 * Reduce Motion keeps the fade, which says a card arrived, and drops the drift and the stagger.
 */
export function cardEntrance(slot: number, reduceMotion: boolean): CardEntrance {
  if (reduceMotion) return { delay: 0, duration: Motion.fast, rise: 0 };
  const step = Math.min(Math.max(0, Math.floor(slot)), CARD_ENTRANCE_MAX_SLOT);
  return { delay: step * CARD_ENTRANCE_STEP_MS, duration: Motion.gentle, rise: CARD_ENTRANCE_RISE };
}

/**
 * The value to decide by on the first frames. The live hook is `null` until its async check
 * resolves, and cards on a cold start mount in that window; the launch value fills it.
 */
export function entranceReduceMotion(live: boolean | null, atLaunch: boolean): boolean {
  return live ?? atLaunch;
}
