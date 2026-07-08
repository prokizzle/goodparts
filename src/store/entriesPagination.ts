// Pure helpers for the journal feed's cursor pagination. Kept out of the store
// so they're unit-testable and covered (the store itself is coverage-excluded).

/** The cursor for the next page: the last loaded entry's RAW created_at string
 *  (full timestamptz precision). Using the verbatim string — not a JS Date
 *  round-trip — means `.lt(created_at, cursor)` excludes exactly that entry and
 *  can't skip sub-millisecond neighbours. Undefined when the list is empty or
 *  the last entry has no cursor. */
export function nextCursor<E extends { createdAtIso?: string }>(entries: E[]): string | undefined {
  return entries[entries.length - 1]?.createdAtIso;
}

/** Append a fetched page after the existing entries, dropping any id already
 *  present (existing wins) so an entry inserted mid-scroll can't duplicate. */
export function appendPage<E extends { id: string }>(existing: E[], page: E[]): E[] {
  const seen = new Set(existing.map((e) => e.id));
  return [...existing, ...page.filter((e) => !seen.has(e.id))];
}

/** Whether more pages likely remain: a full-sized page means there's probably
 *  another; a short (or empty) page is the tail. */
export function computeHasMore(pageLength: number, pageSize: number): boolean {
  return pageLength === pageSize;
}
