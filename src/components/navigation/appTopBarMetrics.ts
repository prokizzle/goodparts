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

/** Where a screen's scrollable content must begin, given the safe-area top inset. */
export function appTopBarContentOffset(topInset: number): number {
  return topInset + APP_TOP_BAR_HEIGHT;
}

/**
 * Routes inside the tab group that render their own header instead of the app bar.
 *
 * `/settings` is in the tab group only so it can be pushed without leaving the tab
 * bar (`href: null` hides it from the bar itself). It already owns a back chevron
 * and a title, and showing a global bar with a Settings button on top of the
 * Settings screen is redundant, so the app bar stands down there. Its nested
 * children (`/settings/theme` and friends) live OUTSIDE the tab group entirely, so
 * the app bar never mounts for them and they need no entry here.
 */
const SELF_HEADED_ROUTES: ReadonlySet<string> = new Set(['/settings']);

/**
 * Whether the app-wide top bar should render for the current route.
 *
 * A screen listed here owns its own header, and MUST keep padding its content by
 * the raw safe-area inset rather than `appTopBarContentOffset` -- with no bar
 * above it, the offset would leave a bar-sized gap.
 */
export function shouldRenderAppTopBar(pathname: string): boolean {
  return !SELF_HEADED_ROUTES.has(pathname);
}
