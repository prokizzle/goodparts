/** Converts Firestore Timestamp, Date, or { seconds } to Date. */
export function dateFromTimestamp(o: unknown): Date | undefined {
  if (!o) return undefined;
  if (o instanceof Date) return o;
  if (typeof (o as { toDate?: unknown }).toDate === 'function')
    return (o as { toDate(): Date }).toDate();
  if (typeof (o as { seconds?: unknown }).seconds === 'number')
    return new Date((o as { seconds: number }).seconds * 1000);
  return undefined;
}

/** Sort comparator — newest first — using `dateFromTimestamp` on `.createdAt`. */
export function sortByCreatedAtDesc(a: unknown, b: unknown): number {
  const da = dateFromTimestamp((a as { createdAt?: unknown }).createdAt)?.getTime() || 0;
  const db = dateFromTimestamp((b as { createdAt?: unknown }).createdAt)?.getTime() || 0;
  return db - da;
}
