import { decisionsWaitingPhrase } from '../activity/needsYou/needsYouCopy';

/** Suffix naming the outstanding work, shared by all three announcements. */
function countsSuffix(inFlightCount: number, failedCount: number, needsYouCount: number): string {
  const parts: string[] = [];
  if (needsYouCount > 0) parts.push(decisionsWaitingPhrase(needsYouCount));
  if (inFlightCount > 0) parts.push(`${inFlightCount} in progress`);
  if (failedCount > 0) parts.push(`${failedCount} ${failedCount === 1 ? 'needs' : 'need'} attention`);
  return parts.length === 0 ? '' : `, ${parts.join(', ')}`;
}

/**
 * Accessibility label for the activity control.
 *
 * One stable verb: the button always opens the activity screen (GOO-475 — it
 * formerly toggled a drawer while the peek was eligible, which made its meaning
 * depend on state the user could not see). The drawer's disclosure now lives on
 * the peek strip's chevron, the only control that opens it. Open "Needs you"
 * decisions are named first (GOO-941): they are the only items only the user can settle.
 */
export function activityBadgeCopy(
  activityCount: number,
  inFlightCount: number,
  failedCount: number,
  needsYouCount = 0,
): string {
  if (activityCount === 0 && needsYouCount === 0) return 'Activity';
  return `Activity${countsSuffix(inFlightCount, failedCount, needsYouCount)}`;
}

const BADGE_CAP = 99;

/**
 * The number on the activity button: what is owed a tap (open decisions and failures), never
 * in-flight work, which the processing ring already shows. Zero hides the badge.
 */
export function activityBadgeNumber(needsYouCount: number, failedCount: number): number | string {
  const total = needsYouCount + failedCount;
  return total > BADGE_CAP ? `${BADGE_CAP}+` : total;
}
