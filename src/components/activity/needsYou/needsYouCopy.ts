/**
 * Copy for the "Needs you" inbox and the shortcuts that act on the same prompts (GOO-941).
 * The final-dismiss wording follows decision 024: a dismissed question is never asked again,
 * so no label may promise a deferral ("Not now").
 */
import type { ServerPrompt } from '../../../supabase/journal';

export type NeedsYouKind = 'partMerge' | 'personMerge' | 'rename';

export const NEEDS_YOU_TITLE = 'Needs you';
export const NEEDS_YOU_FOCUS = 'needs-you';
/** The job queue's own heading, a peer of "Needs you" on the activity screen. */
export const QUEUE_TITLE = 'In the background';

/** "View all 4": the count is the reason to tap. With one decision the banner already shows it. */
export const viewAllText = (count: number): string => `View all ${count}`;
export const viewAllLabel = (count: number): string => `View all ${count} decisions that need you`;
export const showViewAll = (count: number): boolean => count > 1;

export const GROUP_TITLES: Record<NeedsYouKind, string> = {
  partMerge: 'Merge parts',
  personMerge: 'Same person?',
  rename: 'Rename',
};

export const MERGE = 'Merge';
export const KEEP_SEPARATE = 'Keep separate';
/** A person pair asks the question itself, not the operation (GOO-1063); the calls stay merge/dismiss. */
export const SAME_PERSON = 'Same person';
export const DIFFERENT_PEOPLE = 'Different people';
export const KEEP_THIS_NAME = 'Keep this name';
const NOT_ASKED_AGAIN = 'You won’t be asked again.';

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const needsYouSubtitle = (count: number): string =>
  `${plural(count, 'decision', 'decisions')} only you can make`;

export const decisionsWaitingPhrase = (count: number): string =>
  `${plural(count, 'decision', 'decisions')} waiting`;

/** What to announce when the open-decision count changes: only a rise is news. */
export function newDecisionsAnnouncement(previous: number, next: number): string | null {
  if (next <= previous) return null;
  return `${plural(next - previous, 'new decision', 'new decisions')} waiting`;
}

/** Visible wherever the inbox shows the final dismissals, so sighted users learn it too. */
export const FINAL_DISMISS_NOTE = `“${DIFFERENT_PEOPLE}”, “${KEEP_SEPARATE}” and “${KEEP_THIS_NAME}” are final. ${NOT_ASKED_AGAIN}`;

// Accessible names start with the visible label (WCAG 2.5.3), so "Tap Keep separate" works by voice.
export const keepSeparateLabel = (a: string, b: string): string =>
  `${KEEP_SEPARATE}: ${a} and ${b}. ${NOT_ASKED_AGAIN}`;

export const differentPeopleLabel = (a: string, b: string): string =>
  `${DIFFERENT_PEOPLE}: ${a} and ${b}. ${NOT_ASKED_AGAIN}`;

export const mergeLabel = (a: string, b: string): string => `${MERGE} ${a} and ${b}`;

export const samePersonLabel = (a: string, b: string): string => `${SAME_PERSON}: ${a} and ${b}`;

export const keepNameLabel = (name: string): string => `${KEEP_THIS_NAME}: ${name}. ${NOT_ASKED_AGAIN}`;

/** A pair title's spoken form; the visual middle dot is dropped or read as "dot" otherwise. */
export const pairLabel = (a: string, b: string): string => `${a} and ${b}`;

/** A rename title ("Fixer to The Fixer") read as the question it asks. */
export const renameTitleLabel = (name: string, suggested: string): string => `Rename ${name} to ${suggested}?`;

export const partMergeNote = (mergedName: string): string =>
  `Merging keeps “${mergedName}” and moves every entry onto it.`;

export const personMergeNote = (primary: string, secondary: string): string =>
  `Merging folds ${secondary} into ${primary}. This can’t be undone.`;

export const RENAME_NOTE = 'A name that might fit better.';

export const PART_MERGE_FALLBACK = 'These look like the same part.';
export const PERSON_MERGE_FALLBACK = 'These might be the same person.';

export type NeedsYouAction = 'dismissSeparate' | 'dismissDifferent' | 'dismissName' | 'merge' | 'rename';

const DONE: Record<NeedsYouAction, string> = {
  dismissSeparate: 'Kept separate',
  // GOO-1063: a person card's dismissal is "Different people".
  dismissDifferent: 'Marked as different people',
  dismissName: 'Kept this name',
  merge: 'Merged',
  rename: 'Renamed',
};

export const actionDoneAnnouncement = (action: NeedsYouAction): string => DONE[action];

/** The model's reason, when there is one worth a line; absent reasons render no line at all. */
export function promptReason(prompt: Pick<ServerPrompt, 'payload'>): string | null {
  return prompt.payload?.reason?.trim() || null;
}

/** The reason, or the question itself when the model gave none: a card always says what it asks. */
export const promptReasonOr = (prompt: Pick<ServerPrompt, 'payload'>, fallback: string): string =>
  promptReason(prompt) ?? fallback;

export const OFFLINE_HINT = 'You seem to be offline. Try again when you’re connected.';

/** A failed action's inline message; offline, the likely cause is named instead. */
export const actionErrorText = (message: string, online: boolean): string => (online ? message : OFFLINE_HINT);
