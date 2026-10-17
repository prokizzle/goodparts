import type { AgoEcho, AgoSpan } from './agoEcho';

/**
 * The Ago card's words (GOO-766). Every string here waits on Nick's review.
 *
 * Decision 018: no count, streak or score. The spec's example "Since then: 14 takes with them" is
 * a count, so the card says when the entry was written and who was in it, and nothing about how
 * many.
 */

const SPAN_PHRASE: Record<AgoSpan, string> = {
  year: 'A year ago',
  threeMonths: 'Three months ago',
  month: 'A month ago',
};

/** The eyebrow: "A year ago today", "Three months ago this week". */
export function agoEyebrow(echo: Pick<AgoEcho, 'span' | 'onTheDay'>): string {
  return `${SPAN_PHRASE[echo.span]} ${echo.onTheDay ? 'today' : 'this week'}`;
}

/** The line under the entry's title, when a part was detected in it. */
export function agoPartLine(partName: string): string {
  return `${partName} was part of it.`;
}

/** The dismiss control's accessibility label. */
export const AGO_DISMISS_LABEL = 'Dismiss this past entry';

/** What a tap on the card does, for a screen reader. */
export const AGO_OPEN_HINT = 'Opens the entry';

/** The card's accessibility label: the eyebrow, then the title, then the part line. */
export function agoAccessibilityLabel(echo: AgoEcho): string {
  const lines = [agoEyebrow(echo), echo.label, echo.partName ? agoPartLine(echo.partName) : null];
  return lines.filter((line): line is string => line !== null).join('. ');
}
