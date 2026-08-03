import type { ActivityControlMode } from '../navigation/activityDrawerState';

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
 * The verb has to match what the tap will actually do: the same button expands a
 * drawer in place while the peek is eligible, and otherwise opens the activity
 * screen. Announcing "Activity" for both leaves a screen-reader user unable to
 * tell whether they are about to leave the screen.
 */
export function activityBadgeCopy(
  activityCount: number,
  inFlightCount: number,
  failedCount: number,
  mode: ActivityControlMode,
): string {
  const suffix = countsSuffix(inFlightCount, failedCount);
  if (mode === 'expanded') return `Hide activity${suffix}`;
  if (mode === 'collapsed') return `Show activity${suffix}`;
  if (activityCount === 0) return 'Activity';
  return `Activity${suffix}`;
}
