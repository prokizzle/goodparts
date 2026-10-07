/**
 * Collapse rules for a part's "Where it showed up" list (GOO-987).
 *
 * The list can hold up to 100 quotes, and the Going deeper checkbox sits below it (GOO-978),
 * so the screen previews only the first few and offers the rest behind a toggle. The toggle
 * starts collapsed every time the screen opens; nothing is persisted.
 */

/** Rows shown before "Show all". The issue allows 3–4; three keeps the checkbox near. */
export const APPEARANCE_PREVIEW_LIMIT = 3;

export type AppearanceWindow<T> = {
  /** The rows to render, in their original order. A new array; the input is never touched. */
  visible: T[];
  /** Every row the list holds, for the toggle's count. */
  total: number;
  /** False when every row already fits, so no toggle is offered at all. */
  canToggle: boolean;
};

export function appearanceWindow<T>(
  items: readonly T[],
  expanded: boolean,
  limit: number = APPEARANCE_PREVIEW_LIMIT,
): AppearanceWindow<T> {
  const canToggle = items.length > limit;
  return {
    visible: expanded || !canToggle ? [...items] : items.slice(0, limit),
    total: items.length,
    canToggle,
  };
}

export type AppearanceToggle = { label: string; accessibilityLabel: string };

/** Visible text and screen-reader label for the toggle; both carry the count. */
export function appearanceToggle(
  total: number,
  expanded: boolean,
  limit: number = APPEARANCE_PREVIEW_LIMIT,
): AppearanceToggle {
  return expanded
    ? {
        label: 'Show fewer',
        accessibilityLabel: `Show fewer: the first ${limit} of ${total} places this part showed up`,
      }
    : {
        label: `Show all (${total})`,
        accessibilityLabel: `Show all ${total} places this part showed up`,
      };
}
