# GOO-313 — Journal feed pagination, loading, and offline

## Problem

The journal feed shows a day-header count of the full loaded set but renders only
`filtered.slice(0, 5)` (`JournalEntriesSection.tsx`), so the count (e.g. 8) does not
match the visible rows (5). There is no way to see entries beyond the first 5, and
the feed is a non-virtualized `ScrollView`.

## Decisions

1. **Filter × pagination** — filters stay **client-side** (`filterEntries` over the
   loaded store). Auto-pagination (`onEndReached`) runs **only on the unfiltered
   feed**; under an active pill the loaded window is what's shown (clearing the
   filter resumes infinite scroll) — so a sparse filter can't spam the network
   auto-paging the whole history hunting for matches.
2. **Pagination mechanism** — **cursor on `created_at`** (fetch `created_at <` the last
   loaded entry's `created_at`, `limit N`). Insert-safe: no offset drift, no dup/skip.
3. **Offline** — **in-memory + banner**. Keep already-loaded entries visible, show an
   offline banner, pause `loadMore` while offline (detect via `expo-network`). No new
   persistence layer; cold-start-while-offline shows the normal empty state.

## Architecture

### Data (`src/supabase/journal.ts`, coverage-excluded)
- Add `loadMoreEntries(beforeCreatedAt: string, limit = 20): Promise<JournalEntry[]>` (the
  store always passes `PAGE_SIZE` explicitly; the `20` is only a standalone default)
  — same select as `loadEntries` (incl. `entry_parts(parts(role_category,name))` so role
  filters work on paged-in entries), `.lt('created_at', beforeCreatedAt)`,
  `.order('created_at', desc)`, `.limit(limit)`.

### Pure logic (NEW, 100%-covered `.ts`)
- `src/store/entriesPagination.ts`:
  - `nextCursor(entries): string | undefined` — the last entry's RAW `created_at` string
    (`createdAtIso`, kept verbatim from Postgres at full timestamptz precision), so
    `.lt(created_at, cursor)` excludes exactly that row and never skips sub-ms neighbours.
  - `appendPage(existing, page): E[]` — append, dedup by `id` (existing wins).
  - `computeHasMore(pageLength, pageSize): boolean` — `pageLength === pageSize`.
- `src/services/network.ts`:
  - `isOnline(state): boolean` — pure mapping of an `expo-network` state to a boolean
    (`isConnected !== false && isInternetReachable !== false`).

### Store (`src/store/journalStore.ts`, coverage-excluded)
- New state: `hasMoreEntries: boolean`, `isLoadingMore: boolean`, `entriesPageError: string | null`.
- `loadMoreEntries()` action: guard (already loading / no more); cursor via `nextCursor`;
  fetch next page; `appendPage` into `entries`; `computeHasMore`, and stop if a full page
  adds no net-new rows (termination guard); on error set
  `entriesPageError` (keep entries). **Offline is gated by the UI** (`onEndReached` and the
  footer retry both check `online`), not by the store — this keeps the store decoupled
  from the network hook.
- `loadAll` reloads at least the current depth (`max(PAGE_SIZE, loaded)`) so a refresh
  after scrolling doesn't drop paged-in entries, fetches one extra probe row so
  `hasMoreEntries` is exact (a full page equal to the total isn't mistaken for "more"),
  and resets `isLoadingMore` / `entriesPageError`.
- `PAGE_SIZE = 20`.

### Offline hook (NEW `.ts`, added to `collectCoverageFrom` exclusions like the other native hooks)
- `src/hooks/useNetworkStatus.ts` — subscribe to `expo-network` state, expose `online`,
  mapping via the covered `isOnline`.

### UI (`app/(tabs)/journal.tsx` + journal components, `.tsx`, not coverage-gated)
- Outer `ScrollView` → **`FlatList`**:
  - `data` = `filterEntries(entries, filter)`.
  - `ListHeaderComponent` = greeting, insight, record hero, pending cards, in-flight,
    "Your journal" head, filter rail, day-header (`count = data.length`).
  - `renderItem` = `JournalEntryCard`. **`slice(0,5)` removed** → count === shown.
  - `onEndReached` → `loadMoreEntries()` when online and `hasMoreEntries`.
  - `ListFooterComponent` = spinner (`isLoadingMore`) / retry (`entriesPageError`) / offline note.
  - `ListEmptyComponent` = `EmptyPrompt`.
  - Offline banner in the header.

## Acceptance-criteria mapping
- Count matches shown → drop `slice(0,5)`; day-header `count = data.length`.
- Infinite scroll appends without dupes → `onEndReached` + `appendPage` dedup by id.
- Loading indicator + responsive → footer spinner, virtualized `FlatList`.
- Offline: cached shown + indicator → in-memory entries + banner; `loadMore` paused.
- Pagination error → entries stay + retry → `entriesPageError` + footer retry.

## Testing
- `entriesPagination.ts` + `network.ts` — full unit coverage (pure).
- `journalStore` / `journal.ts` / `useNetworkStatus` — coverage-excluded (native/store-facing).
- Typecheck clean; `npm run test:ci` stays at 100% global.
