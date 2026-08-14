export const DAY_MS = 24 * 60 * 60 * 1000;

/** UTC midnight of the local Y/M/D — avoids DST drift between consecutive days. */
export function startOfLocalDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Human-readable label for when the last entry was recorded. */
export function formatLastEntryLabel(date?: Date): string | undefined {
  if (!date) return undefined;

  const today = startOfLocalDay(new Date());
  const entryDay = startOfLocalDay(date);
  const daysAgo = Math.max(0, Math.round((today - entryDay) / DAY_MS));

  if (daysAgo === 0) return 'last entry today';
  if (daysAgo === 1) return 'last entry yesterday';
  if (daysAgo < 7) return `last entry ${daysAgo} days ago`;
  return `last entry ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
}

/** "Wednesday · June 11" style label for the greeting section. */
export function formatTodayLabel(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
    .format(now)
    .replace(',', ' ·');
}
