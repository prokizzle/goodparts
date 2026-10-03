import { createContext } from 'react';

/**
 * Screen-reader focus around the "Needs you" inbox (GOO-941). A card that acted unmounts, and
 * VoiceOver would drop focus to the top of the screen; instead focus goes to the section heading,
 * or back to the screen (the queue heading) when the last card went. Only after an action taken
 * here: a card cleared from another device must not pull focus away from wherever it is.
 */

/** Long enough to cover a merge's confirm dialog and its round trip. */
export const ACTED_WINDOW_MS = 60_000;

export type FocusTarget = 'heading' | 'screen' | null;

export function focusAfterCountChange(
  previous: number,
  next: number,
  actedAt: number | null,
  now: number,
): FocusTarget {
  if (next >= previous || actedAt === null || now - actedAt > ACTED_WINDOW_MS) return null;
  return next > 0 ? 'heading' : 'screen';
}

/**
 * Where to scroll so the section heading clears the status bar and Dynamic Island: the screen
 * draws its own header inside a content container padded by the top inset.
 */
export function needsYouScrollY(sectionY: number, insetTop: number, gap: number): number {
  return Math.max(0, sectionY - insetTop - gap);
}

/** Cards report a press here so the section knows the next disappearance was the user's doing. */
export const NeedsYouActedContext = createContext<() => void>(() => undefined);
