/**
 * How much of the screen the in-app security notice may take (GOO-913).
 *
 * The rule: the notice's text (its label, title, body and any failure line) scrolls inside half
 * the window, less the safe-area top the banner takes over; the action row sits below that
 * scroll, never inside it, with its text growth capped, so "I’ve read this" is always on screen
 * and the app keeps the rest of the window, at any Dynamic Type size.
 */

/** The share of the window the banner's text and safe-area top may fill before the text scrolls. */
export const SECURITY_NOTICE_MAX_SHARE = 0.5;

/** The text keeps at least this much height (a few lines), however short the window. */
export const SECURITY_NOTICE_MIN_TEXT_HEIGHT = 88;

/** The action row's labels stop growing at this font scale, so the row stays short. */
export const SECURITY_NOTICE_ACTION_MAX_FONT_SCALE = 2;

export function securityNoticeTextMaxHeight({
  windowHeight,
  topInset,
}: {
  windowHeight: number;
  topInset: number;
}): number {
  return Math.max(SECURITY_NOTICE_MIN_TEXT_HEIGHT, windowHeight * SECURITY_NOTICE_MAX_SHARE - topInset);
}
