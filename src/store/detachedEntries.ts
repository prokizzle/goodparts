/**
 * Entries entry detail read by id, held apart from the feed (GOO-1047). Quote-backs, recall,
 * the system view, notifications and letters open entries older than the feed's first page, so
 * entry detail reads one by id. It cannot join `entries`: that array is the feed, its paging
 * cursor is its last element's created_at (entriesPagination.ts), and loadAll replaces it whole.
 * Pure: no I/O, no mutation of its inputs.
 */
import { withEntryReflection } from './entryReflection';
import type { FSEntry } from './journalStoreTypes';

type HeldState = { readonly entries: readonly FSEntry[]; readonly detachedEntries: Readonly<Record<string, FSEntry>> };

/**
 * `detachedEntries` after a by-id read answered `entry` for `entryId`: held when the feed does
 * not have it, dropped when the server returned nothing (deleted, or another account's).
 */
export function withDetachedEntry(state: HeldState, entryId: string, entry: FSEntry | null): Record<string, FSEntry> {
  const { [entryId]: _previous, ...rest } = state.detachedEntries;
  if (!entry || state.entries.some((e) => e.id === entryId)) return rest;
  return { ...rest, [entryId]: entry };
}

/** `detachedEntries` with a late reflection applied to `entryId`, or null when nothing changes. */
export function withDetachedReflection(
  detachedEntries: Readonly<Record<string, FSEntry>>,
  entryId: string,
  reflection: string | undefined,
): Record<string, FSEntry> | null {
  const held = detachedEntries[entryId];
  const next = held ? withEntryReflection([held], entryId, reflection) : null;
  return next ? { ...detachedEntries, [entryId]: next[0] } : null;
}
