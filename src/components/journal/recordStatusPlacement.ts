import { promptOptionKey } from './homePromptOptions';
import type { PromptOption } from './promptGenerator';

/**
 * The home tap key for a take with no prompt: Speak freely, and the empty journal's own record
 * prompt. No option key can equal it: a server id is a uuid, and a local key is `daily` or
 * `<kind>:<id>` (see promptOptionKey).
 */
export const SPEAK_FREELY_KEY = 'speak-freely';

/** Where home shows the recording flow's error and hint (RecordHeroFooter). */
export type RecordStatusPlacement =
  | { at: 'hidden' }
  | { at: 'aboveList' }
  | { at: 'speakFreely' }
  | { at: 'card'; key: string };

/**
 * Under the control that raised it. A start can fail without opening the RecordingSheet (the
 * voice model still preparing, a consent save error, a start failure), and the status is then
 * the only feedback, so it has to be next to the Record the user pressed rather than above a
 * list of cards that can push it off screen.
 *
 * @param lastTapKey the key of home's last record tap (promptOptionKey, or SPEAK_FREELY_KEY),
 *   or null when there has been none on home since it was last focused.
 * @param grantRowShown the mic grant row is showing. It stands in for the status, as it did in
 *   the old record card; the footer would otherwise add a second grant row for a denial.
 */
export function recordStatusPlacement(
  lastTapKey: string | null,
  options: readonly PromptOption[],
  grantRowShown: boolean,
): RecordStatusPlacement {
  if (grantRowShown) return { at: 'hidden' };
  if (lastTapKey === SPEAK_FREELY_KEY) return { at: 'speakFreely' };
  // A card that has left the list (retired, or answered from another screen) has nowhere to
  // hold the status, so it falls back to above the list.
  if (lastTapKey !== null && options.some((o) => promptOptionKey(o) === lastTapKey)) {
    return { at: 'card', key: lastTapKey };
  }
  return { at: 'aboveList' };
}
