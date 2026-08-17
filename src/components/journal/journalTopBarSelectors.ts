/** Suffix naming the outstanding work, shared by all three announcements. */
function countsSuffix(inFlightCount: number, failedCount: number): string {
  const parts: string[] = [];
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
 * the peek strip's chevron, the only control that opens it.
 */
export function activityBadgeCopy(
  activityCount: number,
  inFlightCount: number,
  failedCount: number,
): string {
  const suffix = countsSuffix(inFlightCount, failedCount);
  if (activityCount === 0) return 'Activity';
  return `Activity${suffix}`;
}
