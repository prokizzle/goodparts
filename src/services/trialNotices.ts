/**
 * The two trial notices (GOO-1151, parent GOO-1148), so the trial gate is never a surprise:
 * - `one_left`: one calm line on home after the fourth free entry is admitted.
 * - `close_of_trial`: one quiet line on the fifth entry's completed view, with a soft link to the
 *   upgrade screen (opened as `trial_gate`, so it carries the GOO-1150 reveal).
 *
 * Each shows at most once per account. The shown flag is kept on the device under a key that
 * names the account, so a different account on the same phone starts unshown. The moment comes
 * from `trialMoment` (services/trialReveal.ts), which is already `none` for a subscriber, with the
 * `paywall` kill switch off, and for an unread trial count (GOO-547). No notification, no push,
 * nothing on the lock screen or in the widget, and no analytics (decision 034).
 */
import { TRIAL_LIMIT } from '../data/trial';
import { knownLivedTakes, type LivedTake } from '../data/entryProvenance';
import type { TrialMoment } from './trialReveal';

export const TRIAL_NOTICE_KINDS = ['one_left', 'close_of_trial'] as const;
export type TrialNoticeKind = (typeof TRIAL_NOTICE_KINDS)[number];

export interface OneLeftNoticeInputs {
  readonly moment: TrialMoment;
  /** Null until the account's flag has been read: nothing shows before it is. */
  readonly shown: boolean | null;
}

export interface CloseOfTrialInputs extends OneLeftNoticeInputs {
  /** The entry's analysis has finished, so its reply area is showing. */
  readonly entryCompleted: boolean;
  /** The entry is the take that used the last free entry (`trialEndingTakeId`). */
  readonly isTrialEndingTake: boolean;
}

export function oneLeftNoticeDue({ moment, shown }: OneLeftNoticeInputs): boolean {
  return moment === 'one_left' && shown === false;
}

export function closeOfTrialDue({ moment, shown, entryCompleted, isTrialEndingTake }: CloseOfTrialInputs): boolean {
  return moment === 'exhausted' && shown === false && entryCompleted && isTrialEndingTake;
}

/**
 * The take that spent the last free entry, as far as the app can tell, or null. The app holds no
 * marker for it (the server's `trial_counted_at` is not read, and stamps imports too), so it is the
 * newest lived take, and only while the account's lived takes number exactly TRIAL_LIMIT. An import
 * at the head of the feed spends no slot and is skipped. A deleted fifth take leaves four, so the
 * line is suppressed rather than moved onto the fourth; a failed take or an undated one makes the
 * count unreliable, and it is suppressed too.
 */
export function trialEndingTakeId(
  entries: readonly { readonly id: string; readonly createdAt?: Date }[],
  livedTakes: readonly LivedTake[] | null | undefined,
): string | null {
  const takes = knownLivedTakes(entries, livedTakes);
  if (takes.length !== TRIAL_LIMIT) return null;
  if (takes.some((take) => take.createdAt === undefined)) return null;
  const newest = takes.reduce((a, b) => ((b.createdAt as Date).getTime() > (a.createdAt as Date).getTime() ? b : a));
  return newest.id;
}

// Required on use, like killSwitches.ts: the screens that import this run in suites with no
// native storage, where a top-level import would fail the whole file.
function storage(): typeof import('@react-native-async-storage/async-storage').default {
  return (require('@react-native-async-storage/async-storage') as typeof import('@react-native-async-storage/async-storage')).default;
}

export function trialNoticeKey(kind: TrialNoticeKind, uid: string): string {
  return `goodparts:trial-notice:${kind}:${uid}`;
}

/** Whether this account has seen the notice. An unreadable flag reads as seen: never a repeat. */
export async function readTrialNoticeShown(kind: TrialNoticeKind, uid: string): Promise<boolean> {
  try {
    return (await storage().getItem(trialNoticeKey(kind, uid))) !== null;
  } catch {
    return true;
  }
}

/**
 * Remove every trial notice flag of an account, when the account is deleted: nothing is left
 * on the device under a uid no session will hold again. Never rejects; the account is gone.
 */
export async function clearTrialNotices(uid: string): Promise<void> {
  try {
    await storage().multiRemove(TRIAL_NOTICE_KINDS.map((kind) => trialNoticeKey(kind, uid)));
  } catch {
    // Storage refused the removal. The flags hold only 'true' under a dead uid.
  }
}

/** Record the notice as seen. A failed write is dropped: at worst the line shows once more. */
export async function markTrialNoticeShown(kind: TrialNoticeKind, uid: string): Promise<void> {
  try {
    await storage().setItem(trialNoticeKey(kind, uid), 'true');
  } catch {
    // Storage refused the write. The notice is calm and dismissible; showing it again is harmless.
  }
}
