/**
 * The OS font scale at which iOS enters its accessibility sizes: AX1 sets body text to
 * 28pt against the default 17pt. Below it the row keeps its value beside the title.
 */
export const ACCESSIBILITY_FONT_SCALE = 1.6;

/**
 * Whether a settings row should put its value under the title instead of beside it.
 *
 * At AX sizes a value such as "Default" kept its width beside the title, and the title
 * broke mid-word ("typogra / phy") to fit what was left (goodparts-v7i). Stacking gives
 * the title the full row width. An unknown scale keeps the standard layout.
 */
export function stacksRowValue(fontScale: number): boolean {
  return Number.isFinite(fontScale) && fontScale >= ACCESSIBILITY_FONT_SCALE;
}
