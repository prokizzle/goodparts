/**
 * Single source of truth for the app-wide top bar's height -- the mirror of
 * `tabBarMetrics.ts` at the other edge of the screen.
 *
 * The bar OWNS the safe-area top inset, so every screen underneath must start
 * below `inset + height` rather than adding `insets.top` itself. Getting this
 * wrong double-pads the three tabs that previously owned their own inset.
 *
 * 54 is the row height (HitTarget, the minimum tappable control) plus the 10px
 * paddingBottom lifted from the pre-migration journal top bar.
 */
export const APP_TOP_BAR_HEIGHT = 54;

/**
 * Where a screen's scrollable content must begin.
 *
 * `peekHeight` is the CURRENT height of the peek region — the transcribing panel or the
 * pipeline strip — and it is a parameter rather than a constant because the region has
 * three different heights: absent, a one-line strip, and a failed take carrying two lines
 * plus Retry/Discard.
 *
 * Before it existed this returned `topInset + 54` unconditionally while the bar itself
 * grew by whatever the peek added. The bar is `position: absolute`, so the extra height
 * was drawn straight over the first rows of every screen (GOO-368) — the peek hid the
 * content it was reporting on.
 *
 * Defaults to 0 so the no-peek case reads exactly as it did before.
 *
 * Negative and non-finite inputs are floored to 0. A NaN here would propagate into a
 * ScrollView's paddingTop and silently collapse the offset to nothing, which is the same
 * overlap bug arriving by a different route.
 */
export function appTopBarContentOffset(topInset: number, peekHeight = 0): number {
  return safeLength(topInset) + APP_TOP_BAR_HEIGHT + safeLength(peekHeight);
}

/**
 * How far the logo-and-actions row has grown past APP_TOP_BAR_HEIGHT.
 *
 * The row was a fixed 54pt and clipped its controls at the largest text sizes
 * (A11Y-13). It is now `minHeight`, so at AX sizes it can grow. The bar is still
 * `position: absolute`, so that growth must reach screens the same way the peek
 * region does, or the taller row would cover their first lines (GOO-368 again).
 * Shrinking below the minimum is impossible, so this never goes negative.
 */
export function appTopBarRowOverflow(rowHeight: number): number {
  return safeLength(rowHeight - APP_TOP_BAR_HEIGHT);
}

function safeLength(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}
