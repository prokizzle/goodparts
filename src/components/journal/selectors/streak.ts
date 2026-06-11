export const DAY_MS = 24 * 60 * 60 * 1000;

/** UTC midnight of the local Y/M/D — avoids DST drift between consecutive days. */
export function startOfLocalDay(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

/** Returns the number of consecutive-day streak ending today or yesterday. */
export function calculateStreakDays(dates: Date[]): number {
  const today = startOfLocalDay(new Date());
  const yesterday = today - DAY_MS;
  const days = [...new Set(dates.map(startOfLocalDay))].sort((a, b) => b - a);
  if (days.length === 0) return 0;

  // Streak must include today or yesterday; a lone past entry is not a streak.
  if (days[0] !== today && days[0] !== yesterday) return 0;

  let streak = 1;
  for (let i = 1; i < days.length; i += 1) {
    if (days[i - 1] - days[i] !== DAY_MS) break;
    streak += 1;
  }
  return streak;
}
