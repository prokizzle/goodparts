export function activityBadgeCopy(
  activityCount: number,
  inFlightCount: number,
  failedCount: number,
): string {
  if (activityCount === 0) return 'Activity';
  const parts: string[] = [];
  if (inFlightCount > 0) parts.push(`${inFlightCount} in progress`);
  if (failedCount > 0) parts.push(`${failedCount} ${failedCount === 1 ? 'needs' : 'need'} attention`);
  return `Activity, ${parts.join(', ')}`;
}
