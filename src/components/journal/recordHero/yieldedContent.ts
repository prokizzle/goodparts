/**
 * What the record hero shows while the docked sheet owns the live take (GOO-370).
 *
 * ## Why the card went blank
 *
 * The hero's whole job is STARTING a take. Once one is running, `RecordingSheet` owns it
 * app-wide, so the hero renders an empty box of exactly the sheet's collapsed height —
 * reserved purely so the feed does not jump as a take starts and stops. The reservation is
 * right; leaving it empty is what reads as broken.
 *
 * ## Why not simply collapse it
 *
 * Then the feed shifts ~96px the instant someone starts speaking, and back again when they
 * stop. That jolt lands at the exact moment the screen is asking for their attention
 * elsewhere, which is worse than the blank it fixes.
 *
 * ## Why not show the recording UI
 *
 * That is what produced this. The sheet's collapsed bar carries the status, the timer and
 * Stop on every tab, and its expanded panel deliberately adds "only what the bar cannot
 * show" — its own comment records that reusing the hero's recording view once put the
 * elapsed time on screen twice and offered two stop controls. Nothing here may be a
 * control.
 *
 * ## What it shows instead
 *
 * The one thing the live-take surface genuinely cannot show while collapsed: WHAT the take
 * is about. The sheet echoes the prompt only when expanded, and never for a free take — so
 * on the journal tab, mid-sentence, there is otherwise nothing on screen saying what was
 * asked. That is the gap worth filling, and it is static text, so it cannot distract
 * someone who is talking.
 */

import { RECORDING_OPENING_MESSAGE } from '../../recording/recordingSheetState';

export interface YieldedContent {
  /** Small caps line above the body. */
  eyebrow: string;
  /** The prompt being answered, or what a free take is instead. */
  body: string;
}

export const ANSWERING_EYEBROW = "YOU'RE ANSWERING";
export const FREE_EYEBROW = 'SPEAKING FREELY';
export const FREE_BODY = "No prompt. Just what's here.";

/**
 * Resolve the yielded card's content from the prompt the take CAPTURED at its start.
 *
 * One input, not two. `RecordingProvider` sets the captured prompt to undefined for a
 * free take, so absence already means "answers no prompt" — a separate `recordingIsFree`
 * flag would be a second source for the same fact, free to disagree with it.
 *
 * It must be the captured value rather than the card's current selection. The prompt pool
 * is not stable during a take (usePromptSync refreshes server prompts, GOO-318 retires
 * them), so a live read can drift onto a different prompt mid-recording and tell the user
 * they are answering something they are not — misinformation about what their own words
 * are being filed against, which is worse than the blank card this replaced.
 *
 * A blank or whitespace prompt falls through to the free copy rather than an empty body:
 * the point of this module is that the space is never empty again, so every path has to
 * produce something.
 */
export function recordingYieldedContent(promptText: string | undefined, opening = false): YieldedContent {
  if (opening) return { eyebrow: 'OPENING MIC', body: RECORDING_OPENING_MESSAGE };
  const prompt = (promptText ?? '').trim();
  if (prompt.length === 0) return { eyebrow: FREE_EYEBROW, body: FREE_BODY };
  return { eyebrow: ANSWERING_EYEBROW, body: prompt };
}
