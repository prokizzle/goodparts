# Processing Visibility & Global App Chrome Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make in-flight entry processing findable from anywhere in the app by giving each entry one stable feed position and adding a persistent app-wide top bar whose activity button opens a slide-down drawer with a processing peek.

**Architecture:** Three phases, each independently shippable. Phase 1 collapses three separate progress surfaces into one feed row keyed by entry id (fixing a genuine double-render bug where an in-flight entry appears both as a header job card and as a feed entry card). Phase 2 hoists `JournalTopBar` out of the journal screen into an app-level `AppTopBar` rendered above `<Tabs>`, with pipeline jobs lifted into a single shared context so the subscription is not duplicated. Phase 3 adds the tap-to-expand activity drawer and its peek strip, with a rank rule so only one full-width persistent surface exists at a time.

**Tech Stack:** Expo SDK 57, expo-router ~57.0.4, React Native 0.86, TypeScript 6, Zustand, reselect (`createSelector`), react-native-reanimated 4.5.0, react-native-safe-area-context ~5.7.0, Jest (jest-expo preset).

## Global Constraints

- **Coverage:** `coverageThreshold` is **100%** on branches/functions/lines/statements, and `collectCoverageFrom` is `src/**/*.ts` only. Every **new `.ts`** file must be 100% covered. `.tsx` files are **not** collected — keep decision logic in `.ts` helpers and keep `.tsx` presentational. This is the established repo convention.
- **Test location:** `__tests__/**/*.test.ts` or `.test.tsx` (jest `testMatch`).
- **Purity convention:** helper modules under `src/store/` and `src/components/journal/` are pure — no I/O, no `Date.now()`, no `Math.random()`, never mutate inputs, always return new arrays.
- **Theme:** consume colors via `useTheme()`, never the raw `Colors` constant, or dark mode will not apply.
- **Copy:** no em-dashes in user-facing strings (enforced by prior commit `d194e5e`).
- **Expo:** read `https://docs.expo.dev/versions/v57.0.0/` before writing any Expo API code.
- **No new dependencies.** `reanimated` 4.5.0, `gesture-handler` ~2.32.0 and `@gorhom/bottom-sheet` ^5.2.14 are already installed. There are **no** separate `@react-navigation/*` packages in the lockfile — expo-router 57 vendors its navigation internals. Do not import from `@react-navigation/elements`.
- **Verify commands:** `npm run typecheck` and `npx jest <path>` after each task; `npm run test:ci` before the final commit of each phase.
- **Staging:** always `git add` explicit paths, never `git add -A`. `coverage/` is in `.gitignore` but its files were committed before that rule existed, so any `--coverage` run leaves them dirty. Run `git checkout -- coverage/` after committing to discard that churn.

---

## File Structure

**Phase 1 — one feed row per entry**

| File | Responsibility |
|---|---|
| Create `src/components/journal/journalFeedItems.ts` | Pure builder composing pending cards + entries + in-flight jobs into one ordered, de-duplicated feed list. |
| Create `src/components/journal/__tests__/journalFeedItems.test.ts` | 100% coverage of the builder. |
| Create `src/components/journal/JournalFeedRow.tsx` | Presentational switch: pending card / in-progress card / finished entry card. |
| Modify `src/components/journal/index.ts` | Export `JournalFeedRow`, drop `JournalInFlightList`. |
| Delete `src/components/journal/JournalInFlightList.tsx` | Its "Coming in" section is the design error being removed. |
| Modify `app/(tabs)/journal.tsx` | Feed data becomes `JournalFeedItem[]`; header loses the in-flight list and the pending block. |

**Phase 2 — app-level chrome**

| File | Responsibility |
|---|---|
| Create `src/components/navigation/appTopBarMetrics.ts` | Height constant for the top bar, mirroring `tabBarMetrics.ts`. |
| Create `src/components/navigation/PipelineJobsProvider.tsx` | Calls `usePipelineJobs()` **once**, shares jobs via context. |
| Create `src/components/navigation/AppTopBar.tsx` | The persistent header: logo + Pro pill + settings + activity button. |
| Modify `app/(tabs)/_layout.tsx` | Wrap in `PipelineJobsProvider`, render `<AppTopBar />` above `<Tabs>`. |
| Modify `app/(tabs)/journal.tsx` | Remove local `JournalTopBar` + `fixedHeader`; consume shared jobs. |
| Modify `app/(tabs)/insights.tsx`, `parts.tsx`, `mentions.tsx` | Replace `insets.top` padding with the shared header offset. |

**Phase 3 — drawer + peek**

| File | Responsibility |
|---|---|
| Create `src/components/navigation/activityDrawerState.ts` | Pure: peek visibility, rank rule, peek summary text. |
| Create `src/components/navigation/__tests__/activityDrawerState.test.ts` | 100% coverage. |
| Create `src/components/navigation/ActivityPeekStrip.tsx` | The always-visible one-line strip. |
| Create `src/components/navigation/ActivityDrawer.tsx` | Tap-to-expand panel listing in-flight jobs. |
| Modify `src/components/navigation/AppTopBar.tsx` | Own drawer open state; render strip + drawer. |

---

## Phase 1 — One Feed Row Per Entry

### Task 1: Pure feed builder

**Files:**
- Create: `src/components/journal/journalFeedItems.ts`
- Test: `src/components/journal/__tests__/journalFeedItems.test.ts`

**Interfaces:**
- Consumes: `PendingTranscription` from `src/store/pendingTranscriptions.ts`; `PipelineJob` from `src/data/pipeline.ts`.
- Produces: `type JournalFeedItem<E>`, `function buildJournalFeed<E extends { id: string }>(pending, entries, inFlightJobs): JournalFeedItem<E>[]`. Task 2 renders these items; Task 3 wires them into the FlatList.

**Why de-duplication is the point:** `usePipelineJobs` builds each job with `id: entry.id`, and `mapEntriesForDisplay` does not filter by status. So an in-flight entry is currently rendered **twice** — once as a `ProcessingEntryCard` in the header and once as a `JournalEntryCard` in the feed. Attaching the job to the entry row by shared id removes the duplicate and gives the entry one stable position.

- [ ] **Step 1: Write the failing test**

Create `src/components/journal/__tests__/journalFeedItems.test.ts`:

```ts
import { buildJournalFeed, type JournalFeedItem } from '../journalFeedItems';
import type { PendingTranscription } from '../../../store/pendingTranscriptions';
import type { PipelineJob } from '../../../data/pipeline';

const card = (over: Partial<PendingTranscription> = {}): PendingTranscription => ({
  jobId: 'p1',
  durationSec: 12,
  promptId: null,
  createdAt: 1_000,
  status: 'transcribing',
  ...over,
});

const job = (over: Partial<PipelineJob> = {}): PipelineJob => ({
  id: 'e1',
  type: 'entry',
  title: 'Voice entry',
  state: 'running',
  stageIndex: 2,
  stageKey: 'cleaning',
  stageProgress: 0.5,
  subIndex: 0,
  ...over,
});

const entry = (id: string) => ({ id });

describe('buildJournalFeed', () => {
  it('returns an empty list when there is nothing at all', () => {
    expect(buildJournalFeed([], [], [])).toEqual([]);
  });

  it('puts pending cards above entries, newest pending first', () => {
    const feed = buildJournalFeed(
      [card({ jobId: 'old', createdAt: 1_000 }), card({ jobId: 'new', createdAt: 9_000 })],
      [entry('e1')],
      [],
    );
    expect(feed.map((i) => i.key)).toEqual(['pending:new', 'pending:old', 'entry:e1']);
  });

  it('preserves the incoming entry order exactly', () => {
    const feed = buildJournalFeed([], [entry('a'), entry('b'), entry('c')], []);
    expect(feed.map((i) => i.key)).toEqual(['entry:a', 'entry:b', 'entry:c']);
  });

  it('attaches an in-flight job to its entry by shared id instead of emitting a second row', () => {
    const feed = buildJournalFeed([], [entry('e1'), entry('e2')], [job({ id: 'e2' })]);
    expect(feed).toHaveLength(2);
    const e2 = feed.find((i) => i.key === 'entry:e2');
    expect(e2?.kind).toBe('entry');
    expect(e2?.kind === 'entry' && e2.job?.id).toBe('e2');
    const e1 = feed.find((i) => i.key === 'entry:e1');
    expect(e1?.kind === 'entry' && e1.job).toBeUndefined();
  });

  it('drops an in-flight job whose entry is not in the list', () => {
    const feed = buildJournalFeed([], [entry('e1')], [job({ id: 'ghost' })]);
    expect(feed).toHaveLength(1);
    expect(feed[0].key).toBe('entry:e1');
  });

  it('keeps only transcribing, failed and offline pending cards', () => {
    const feed = buildJournalFeed(
      [
        card({ jobId: 't', status: 'transcribing' }),
        card({ jobId: 'f', status: 'failed', error: 'boom' }),
        card({ jobId: 'o', status: 'offline' }),
        { ...card({ jobId: 'x' }), status: 'done' as unknown as PendingTranscription['status'] },
      ],
      [],
      [],
    );
    expect(feed.map((i) => i.key).sort()).toEqual(['pending:f', 'pending:o', 'pending:t']);
  });

  it('de-duplicates pending cards sharing a jobId, keeping the first', () => {
    const first = card({ jobId: 'dup', durationSec: 1 });
    const feed = buildJournalFeed([first, card({ jobId: 'dup', durationSec: 99 })], [], []);
    expect(feed).toHaveLength(1);
    expect(feed[0].kind === 'pending' && feed[0].value.durationSec).toBe(1);
  });

  it('never mutates its inputs', () => {
    const pending = [card({ jobId: 'p1' })];
    const entries = [entry('e1')];
    const jobs = [job({ id: 'e1' })];
    buildJournalFeed(pending, entries, jobs);
    expect(pending).toHaveLength(1);
    expect(entries).toEqual([{ id: 'e1' }]);
    expect(jobs).toHaveLength(1);
  });

  it('is generic over the entry shape', () => {
    const feed: JournalFeedItem<{ id: string; title: string }>[] = buildJournalFeed(
      [],
      [{ id: 'e1', title: 'A hard call' }],
      [],
    );
    expect(feed[0].kind === 'entry' && feed[0].value.title).toBe('A hard call');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/components/journal/__tests__/journalFeedItems.test.ts`
Expected: FAIL — `Cannot find module '../journalFeedItems'`.

- [ ] **Step 3: Write the implementation**

Create `src/components/journal/journalFeedItems.ts`:

```ts
import type { PipelineJob } from '../../data/pipeline';
import type { PendingTranscription } from '../../store/pendingTranscriptions';

/**
 * One row of the journal feed.
 *
 * An entry that is still moving through the pipeline does NOT get its own
 * separate row: the job is attached to the entry row that shares its id, so the
 * entry occupies ONE stable position from the moment it is created until it is
 * enriched. `usePipelineJobs` builds every job with `id: entry.id`, which is what
 * makes that join possible — and what previously caused an in-flight entry to be
 * rendered twice (once in the "Coming in" header section, once in the feed).
 */
export type JournalFeedItem<E> =
  | { kind: 'pending'; key: string; value: PendingTranscription }
  | { kind: 'entry'; key: string; value: E; job?: PipelineJob };

/** Pending statuses that are still worth a card. A success is REMOVED, never "done". */
const VISIBLE_PENDING: ReadonlySet<PendingTranscription['status']> = new Set([
  'transcribing',
  'failed',
  'offline',
]);

/**
 * Compose the single journal feed.
 *
 * Ordering: pending takes (newest first) sit above entries, and entries keep the
 * order they arrive in — the store already returns them newest-first, and
 * re-sorting here would silently fight whatever the caller filtered or paginated.
 *
 * Pure: no I/O, no clock, inputs are never mutated.
 */
export function buildJournalFeed<E extends { id: string }>(
  pending: readonly PendingTranscription[],
  entries: readonly E[],
  inFlightJobs: readonly PipelineJob[],
): JournalFeedItem<E>[] {
  const jobsByEntryId = new Map<string, PipelineJob>();
  for (const job of inFlightJobs) {
    if (!jobsByEntryId.has(job.id)) jobsByEntryId.set(job.id, job);
  }

  const seen = new Set<string>();
  const pendingItems: JournalFeedItem<E>[] = pending
    .filter((c) => {
      if (!VISIBLE_PENDING.has(c.status)) return false;
      if (seen.has(c.jobId)) return false;
      seen.add(c.jobId);
      return true;
    })
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((value) => ({ kind: 'pending' as const, key: `pending:${value.jobId}`, value }));

  const entryItems: JournalFeedItem<E>[] = entries.map((value) => {
    const job = jobsByEntryId.get(value.id);
    return job
      ? { kind: 'entry' as const, key: `entry:${value.id}`, value, job }
      : { kind: 'entry' as const, key: `entry:${value.id}`, value };
  });

  return [...pendingItems, ...entryItems];
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest src/components/journal/__tests__/journalFeedItems.test.ts --coverage --collectCoverageFrom='src/components/journal/journalFeedItems.ts'`
Expected: PASS, and 100% on all four coverage metrics.

- [ ] **Step 5: Typecheck**

Run: `npm run typecheck`
Expected: no output (success).

- [ ] **Step 6: Commit**

```bash
git add src/components/journal/journalFeedItems.ts src/components/journal/__tests__/journalFeedItems.test.ts
git commit -m "feat(journal): add a single feed builder that joins jobs to their entries"
```

---

### Task 2: Feed row component

**Files:**
- Create: `src/components/journal/JournalFeedRow.tsx`
- Modify: `src/components/journal/index.ts`

**Interfaces:**
- Consumes: `JournalFeedItem` from Task 1; existing `PendingEntryCard`, `ProcessingEntryCard`, `JournalEntryCard`.
- Produces: `<JournalFeedRow item onOpenEntry onRetryPending onDiscardPending />`. Task 3 renders it as the FlatList `renderItem`.

No test: `.tsx` is not in `collectCoverageFrom` and the repo convention is that `.tsx` stays presentational. All branching logic worth testing already lives in `buildJournalFeed`.

- [ ] **Step 1: Write the component**

Create `src/components/journal/JournalFeedRow.tsx`:

```tsx
import { View, StyleSheet } from 'react-native';
import type { JournalEntry } from '../../data/model';
import type { JournalFeedItem } from './journalFeedItems';
import { JournalEntryCard } from './JournalEntryCard';
import { PendingEntryCard } from './PendingEntryCard';
import { ProcessingEntryCard } from '../ProcessingEntryCard';

interface JournalFeedRowProps {
  item: JournalFeedItem<JournalEntry>;
  onOpenEntry: (id: string) => void;
  onRetryPending: (jobId: string) => void;
  onDiscardPending: (jobId: string) => void;
}

/**
 * Renders one feed row in whichever state it is currently in. The three states
 * are the SAME position in the list, which is the whole point: an entry is born
 * at the top of the feed and stays there while it transcribes and processes,
 * instead of teleporting between a header section and the feed.
 */
export function JournalFeedRow({
  item,
  onOpenEntry,
  onRetryPending,
  onDiscardPending,
}: JournalFeedRowProps) {
  if (item.kind === 'pending') {
    return (
      <View style={styles.row}>
        <PendingEntryCard
          pending={item.value}
          onRetry={() => onRetryPending(item.value.jobId)}
          onDiscard={() => onDiscardPending(item.value.jobId)}
        />
      </View>
    );
  }
  if (item.job) {
    return (
      <View style={styles.row}>
        <ProcessingEntryCard job={item.job} />
      </View>
    );
  }
  return <JournalEntryCard entry={item.value} onPress={() => onOpenEntry(item.value.id)} />;
}

const styles = StyleSheet.create({
  // JournalEntryCard carries its own horizontal padding; the two in-progress
  // cards do not, so they get it here rather than each learning about the feed.
  row: { paddingHorizontal: 18, marginBottom: 10 },
});
```

- [ ] **Step 2: Update the barrel**

In `src/components/journal/index.ts`, remove the `JournalInFlightList` export and add `JournalFeedRow`:

```ts
export { JournalFeedRow } from './JournalFeedRow';
```

Delete this line:

```ts
export { JournalInFlightList } from './JournalInFlightList';
```

- [ ] **Step 3: Delete the obsolete section component**

```bash
git rm src/components/journal/JournalInFlightList.tsx
```

- [ ] **Step 4: Typecheck**

Run: `npm run typecheck`
Expected: errors ONLY in `app/(tabs)/journal.tsx` (it still imports `JournalInFlightList`). Task 3 fixes them. Do not commit yet.

---

### Task 3: Wire the journal screen to the single feed

**Files:**
- Modify: `app/(tabs)/journal.tsx`

**Interfaces:**
- Consumes: `buildJournalFeed` (Task 1), `JournalFeedRow` (Task 2).
- Produces: nothing consumed by later tasks.

- [ ] **Step 1: Swap the imports**

In `app/(tabs)/journal.tsx`, change the journal barrel import so `JournalInFlightList` and `PendingEntryCard` are gone and `JournalFeedRow` is present:

```tsx
import { InsightBriefCard, JournalDayHeader, JournalEntryCard, JournalFeedRow, JournalFilterRail, JournalGreeting, JournalTopBar, MergeCandidateBanner, RecordHeroCard, type JournalFilter } from '../../src/components/journal';
```

Replace the `mergeForFeed` import:

```tsx
import { buildJournalFeed, type JournalFeedItem } from '../../src/components/journal/journalFeedItems';
```

Delete this line:

```tsx
import { mergeForFeed } from '../../src/store/pendingTranscriptions';
```

- [ ] **Step 2: Build the feed above the return**

Immediately after the existing `const listRef = useRef<FlatList<JournalEntry>>(null);` line, change that line and add the feed:

```tsx
  const listRef = useRef<FlatList<JournalFeedItem<JournalEntry>>>(null);
  // One list for everything: pending takes, entries still in the pipeline (joined
  // to their entry by id), and finished entries. `filtered` is the user's active
  // filter applied to entries only — pending takes are never filtered out.
  const feed = buildJournalFeed(pendingTranscriptions, filtered, inFlight);
```

- [ ] **Step 3: Point the FlatList at the feed**

Replace the `data`, `keyExtractor` and `renderItem` props:

```tsx
        data={feed}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => (
          <JournalFeedRow
            item={item}
            onOpenEntry={(id) => router.push({ pathname: '/entry/[id]', params: { id } })}
            onRetryPending={onRetryPending}
            onDiscardPending={onDiscardPending}
          />
        )}
```

- [ ] **Step 4: Remove both obsolete header blocks**

Delete the in-flight list line from `ListHeaderComponent`:

```tsx
            <JournalInFlightList jobs={inFlight} onOpenActivity={() => router.push('/activity')} />
```

And delete the whole optimistic-pending block plus its comment:

```tsx
            {/* Optimistic pending-transcription cards sit ABOVE the entries feed
                (deduped by jobId — the mergeForFeed rule); a card resolves to the
                real entry when its save completes. */}
            {mergeForFeed(pendingTranscriptions, []).map((item) =>
              item.kind === 'pending' ? (
                <PendingEntryCard
                  key={item.value.jobId}
                  pending={item.value}
                  onRetry={() => onRetryPending(item.value.jobId)}
                  onDiscard={() => onDiscardPending(item.value.jobId)}
                />
              ) : null,
            )}
```

- [ ] **Step 5: Fix the empty state condition**

`ListEmptyComponent` only renders when `data` is empty, and `feed` now contains pending takes. Change the guard so a user whose only content is an in-flight take does not see "Nothing here yet":

```tsx
        ListEmptyComponent={
          entries.length === 0 && pendingTranscriptions.length === 0 ? (
            <EmptyPrompt text="Nothing here yet. Speak when you're ready." onPress={onRecord} />
          ) : (
            // Entries exist but none match the active filter — don't imply the
            // journal is empty; tapping clears the filter back to all.
            <EmptyPrompt text="No entries match this filter." onPress={() => setFilter('all')} />
          )
        }
```

- [ ] **Step 6: Delete the superseded merge helper**

`buildJournalFeed` replaces `mergeForFeed`, which now has no callers. Leaving it would be dead production code.

In `src/store/pendingTranscriptions.ts`, delete the `mergeForFeed` function, the `FeedItem` type, and their doc comments. Keep `add`, `fail`, `markOffline` and `resolve` untouched.

In `src/store/__tests__/pendingTranscriptions.test.ts`, delete the entire `describe('mergeForFeed', ...)` block and drop `mergeForFeed` and `FeedItem` from the import list at the top of the file.

If anything else still imports either symbol, `npm run typecheck` in the next step will say so — fix those call sites rather than restoring the function.

- [ ] **Step 7: Typecheck and run the full suite**

Run: `npm run typecheck && npm run test:ci`
Expected: typecheck clean; all tests pass; coverage threshold met (deleting `mergeForFeed` removes both the code and its tests, so `pendingTranscriptions.ts` stays at 100%).

- [ ] **Step 8: Verify in the app**

Run: `npm run ios`
Record a short entry. Confirm: the new row appears at the top of "Your journal" and **stays in that one position** through transcribing and pipeline processing, there is no "Coming in" section, and the entry is not rendered twice.

- [ ] **Step 9: Commit**

Stage explicit paths, never `git add -A`: `coverage/` is listed in `.gitignore` but its files were committed before that rule existed, so running Jest with `--coverage` leaves them showing as modified. `git add -A` would sweep that churn into your commit.

```bash
git add "app/(tabs)/journal.tsx" src/store/pendingTranscriptions.ts src/store/__tests__/pendingTranscriptions.test.ts
git commit -m "feat(journal): give each entry one stable feed position while it processes"
git checkout -- coverage/   # discard coverage artifact churn
```

---

## Phase 2 — App-Level Chrome

### Task 4: Top bar height metric

**Files:**
- Create: `src/components/navigation/appTopBarMetrics.ts`
- Test: `src/components/navigation/__tests__/appTopBarMetrics.test.ts`

**Interfaces:**
- Produces: `APP_TOP_BAR_HEIGHT: number`, `appTopBarContentOffset(topInset: number): number`. Tasks 6-8 use the offset to pad screen content below the header.

- [ ] **Step 1: Write the failing test**

Create `src/components/navigation/__tests__/appTopBarMetrics.test.ts`:

```ts
import { APP_TOP_BAR_HEIGHT, appTopBarContentOffset } from '../appTopBarMetrics';

describe('appTopBarMetrics', () => {
  it('exposes the bar height as a positive number', () => {
    expect(APP_TOP_BAR_HEIGHT).toBeGreaterThan(0);
  });

  it('adds the safe-area top inset to the bar height', () => {
    expect(appTopBarContentOffset(59)).toBe(59 + APP_TOP_BAR_HEIGHT);
  });

  it('handles a zero inset (Android without a notch)', () => {
    expect(appTopBarContentOffset(0)).toBe(APP_TOP_BAR_HEIGHT);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/components/navigation/__tests__/appTopBarMetrics.test.ts`
Expected: FAIL — `Cannot find module '../appTopBarMetrics'`.

- [ ] **Step 3: Write the implementation**

Create `src/components/navigation/appTopBarMetrics.ts`:

```ts
/**
 * Single source of truth for the app-wide top bar's height — the mirror of
 * `tabBarMetrics.ts` at the other edge of the screen.
 *
 * The bar OWNS the safe-area top inset, so every screen underneath must start
 * below `inset + height` rather than adding `insets.top` itself. Getting this
 * wrong double-pads the three tabs that previously owned their own inset.
 *
 * 44 is the row height (HitTarget, the minimum tappable control) plus the 10px
 * paddingBottom lifted from JournalTopBar's original styles.
 */
export const APP_TOP_BAR_HEIGHT = 54;

/** Where a screen's scrollable content must begin, given the safe-area top inset. */
export function appTopBarContentOffset(topInset: number): number {
  return topInset + APP_TOP_BAR_HEIGHT;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest src/components/navigation/__tests__/appTopBarMetrics.test.ts --coverage --collectCoverageFrom='src/components/navigation/appTopBarMetrics.ts'`
Expected: PASS at 100%.

- [ ] **Step 5: Commit**

```bash
git add src/components/navigation/appTopBarMetrics.ts src/components/navigation/__tests__/appTopBarMetrics.test.ts
git commit -m "feat(navigation): add the app top bar height metric"
```

---

### Task 5: Shared pipeline-jobs context

**Files:**
- Create: `src/components/navigation/PipelineJobsProvider.tsx`

**Interfaces:**
- Consumes: `usePipelineJobs` from `src/hooks/usePipelineJobs.ts`.
- Produces: `<PipelineJobsProvider>` and `usePipelineJobsContext(): readonly PipelineJob[]`. Tasks 6 and 7 both consume this instead of calling `usePipelineJobs` directly.

**Why this exists:** `usePipelineJobs` opens a live Supabase Realtime (or Firestore) subscription. Once both `AppTopBar` and the journal screen need jobs, calling the hook in two places would open two subscriptions. Calling it once and sharing avoids that. This is the "global logic" the top bar needs, and it is a context, not a dependency.

- [ ] **Step 1: Write the provider**

Create `src/components/navigation/PipelineJobsProvider.tsx`:

```tsx
import { createContext, useContext, type ReactNode } from 'react';
import { usePipelineJobs } from '../../hooks/usePipelineJobs';
import type { PipelineJob } from '../../data/pipeline';

const PipelineJobsContext = createContext<readonly PipelineJob[]>([]);

/**
 * Calls `usePipelineJobs()` exactly ONCE for the whole tab tree and shares the
 * result. `usePipelineJobs` opens a live subscription, so mounting it in both the
 * app top bar and the journal screen would open two of them.
 */
export function PipelineJobsProvider({ children }: { children: ReactNode }) {
  const jobs = usePipelineJobs();
  return <PipelineJobsContext.Provider value={jobs}>{children}</PipelineJobsContext.Provider>;
}

/** The shared pipeline jobs. Defaults to an empty list outside the provider. */
export function usePipelineJobsContext(): readonly PipelineJob[] {
  return useContext(PipelineJobsContext);
}
```

- [ ] **Step 2: Typecheck**

Run: `npm run typecheck`
Expected: clean.

- [ ] **Step 3: Commit**

```bash
git add src/components/navigation/PipelineJobsProvider.tsx
git commit -m "feat(navigation): share pipeline jobs through one context"
```

---

### Task 6: The app top bar

**Files:**
- Create: `src/components/navigation/AppTopBar.tsx`
- Modify: `app/(tabs)/_layout.tsx`

**Interfaces:**
- Consumes: `usePipelineJobsContext` (Task 5), `APP_TOP_BAR_HEIGHT` (Task 4), existing `selectPartitionedJobs`, `JournalTopBarActions`, `LogoMark`.
- Produces: `<AppTopBar />`. Task 9 adds the peek strip and drawer to it.

- [ ] **Step 1: Write the component**

Create `src/components/navigation/AppTopBar.tsx`:

```tsx
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { useRevenueCat } from '../../revenuecat/provider';
import { useRecording } from '../recording/RecordingProvider';
import { selectPartitionedJobs } from '../../store/journalStoreSelectors';
import { LogoMark } from '../primitives';
import { JournalTopBarActions } from '../journal/JournalTopBarActions';
import { usePipelineJobsContext } from './PipelineJobsProvider';
import { APP_TOP_BAR_HEIGHT } from './appTopBarMetrics';

/**
 * The persistent app header. Rendered ONCE above <Tabs> so it never remounts on a
 * tab change — a navigator-owned header is per-screen and would reset the activity
 * drawer's open state every time the user switched tabs.
 *
 * It owns the safe-area top inset for the whole tab tree; screens underneath pad
 * with appTopBarContentOffset() rather than adding insets.top themselves.
 */
export function AppTopBar() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isPro } = useRevenueCat();
  const { showPaywall } = useRecording();
  const jobs = usePipelineJobsContext();
  const { inFlight, failedCount, activityCount } = selectPartitionedJobs(jobs);

  return (
    <View
      style={[
        styles.bar,
        { paddingTop: insets.top, height: insets.top + APP_TOP_BAR_HEIGHT, backgroundColor: colors.background },
      ]}
    >
      <View style={styles.row}>
        <LogoMark />
        <View style={{ flex: 1 }} />
        <JournalTopBarActions
          isPro={isPro}
          activityCount={activityCount}
          inFlightCount={inFlight.length}
          failedCount={failedCount}
          onOpenPro={showPaywall}
          onOpenSettings={() => router.push('/settings')}
          onOpenActivity={() => router.push('/activity')}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
});
```

- [ ] **Step 2: Mount it in the tab layout**

Rewrite `app/(tabs)/_layout.tsx`:

```tsx
import { Tabs } from 'expo-router';
import { useMemo } from 'react';
import { NativeTabBar } from '../../src/components/navigation/NativeTabBar';
import { AppTopBar } from '../../src/components/navigation/AppTopBar';
import { PipelineJobsProvider } from '../../src/components/navigation/PipelineJobsProvider';
import { usePromptSync } from '../../src/hooks/usePromptSync';
import { RecordingProvider } from '../../src/components/recording/RecordingProvider';

export default function TabLayout() {
  // Keep server prompts live across the app while authenticated (GOO-319).
  usePromptSync();
  const screenOptions = useMemo(() => ({
    headerShown: false,
  }), []);
  // The voice model warms in the background (owned by RecordingProvider) — the tabs
  // render immediately. The record affordance gates on model readiness, so a slow or
  // failed model download never walls off the whole app (Guideline 2.1).
  //
  // AppTopBar renders as a SIBLING of <Tabs>, not as a navigator header: it must
  // survive tab switches so the activity drawer keeps its state. It is inside
  // RecordingProvider because it uses useRecording() for the paywall.
  return (
    <RecordingProvider>
      <PipelineJobsProvider>
        <AppTopBar />
        <Tabs screenOptions={screenOptions} tabBar={(props) => <NativeTabBar {...props} />}>
          <Tabs.Screen name="journal" options={{ tabBarLabel: 'Journal' }} />
          <Tabs.Screen name="mentions" options={{ tabBarLabel: 'Mentions' }} />
          <Tabs.Screen name="parts" options={{ tabBarLabel: 'Parts' }} />
          <Tabs.Screen name="insights" options={{ tabBarLabel: 'Insights' }} />
          <Tabs.Screen name="settings" options={{ href: null }} />
        </Tabs>
      </PipelineJobsProvider>
    </RecordingProvider>
  );
}
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck`
Expected: clean.

- [ ] **Step 4: Verify visually (expect overlap — that is Task 7/8's job)**

Run: `npm run ios`
Expected: the bar is visible on all four tabs. Screen content currently renders **underneath** it because the screens still add their own `insets.top`. Tasks 7 and 8 fix that.

- [ ] **Step 5: Commit**

```bash
git add src/components/navigation/AppTopBar.tsx "app/(tabs)/_layout.tsx"
git commit -m "feat(navigation): render one persistent app top bar above the tabs"
```

---

### Task 7: Move the journal off its local top bar

**Files:**
- Modify: `app/(tabs)/journal.tsx`

- [ ] **Step 1: Consume the shared jobs**

Replace this line:

```tsx
  const jobs = usePipelineJobs();
```

with:

```tsx
  const jobs = usePipelineJobsContext();
```

Replace the import:

```tsx
import { usePipelineJobs } from '../../src/hooks/usePipelineJobs';
```

with:

```tsx
import { usePipelineJobsContext } from '../../src/components/navigation/PipelineJobsProvider';
```

- [ ] **Step 2: Delete the local header block**

Remove the entire fixed-header `View` and its comment from the render:

```tsx
      {/* Pinned home top bar — stays put while the feed scrolls so app nav and the
          live processing ring remain reachable (GOO-321). It owns the safe-area
          top inset, so the list below no longer adds it. */}
      <View style={[styles.fixedHeader, { paddingTop: insets.top }]}>
        <JournalTopBar
          isPro={isPro}
          activityCount={activityCount}
          inFlightCount={inFlight.length}
          failedCount={failedCount}
          onOpenPro={showPaywall}
          onOpenSettings={() => router.push('/settings')}
          onOpenActivity={() => router.push('/activity')}
        />
      </View>
```

Drop `JournalTopBar` from the journal barrel import in this file.

`JournalTopBar` now has no callers — `AppTopBar` composes `LogoMark` + `JournalTopBarActions` directly. Delete the component and its barrel export so it does not linger as dead code:

```bash
git rm src/components/journal/JournalTopBar.tsx
```

and remove this line from `src/components/journal/index.ts`:

```ts
export { JournalTopBar } from './JournalTopBar';
```

Leave `JournalTopBarActions.tsx` where it is — `AppTopBar` imports it directly, and Task 12 edits it.

- [ ] **Step 3: Pad the list below the shared header**

Change the FlatList `contentContainerStyle` so it clears the app bar:

```tsx
        contentContainerStyle={{ paddingTop: appTopBarContentOffset(insets.top) + 10, paddingBottom: 120 }}
```

Add the import:

```tsx
import { appTopBarContentOffset } from '../../src/components/navigation/appTopBarMetrics';
```

- [ ] **Step 4: Typecheck**

Run: `npm run typecheck`
Expected: clean. If `isPro`, `showPaywall`, `activityCount` or `failedCount` are now unused in this file, remove those bindings — TypeScript will not flag unused locals, so check by eye. Keep `inFlight` (Task 3's `buildJournalFeed` call uses it).

- [ ] **Step 5: Verify**

Run: `npm run ios`
Expected: exactly one top bar on the journal tab, feed starts below it, nothing clipped.

- [ ] **Step 6: Commit**

```bash
git add "app/(tabs)/journal.tsx"
git commit -m "refactor(journal): use the shared app top bar and job context"
```

---

### Task 8: Pad the three headerless tabs

**Files:**
- Modify: `app/(tabs)/insights.tsx`, `app/(tabs)/parts.tsx`, `app/(tabs)/mentions.tsx`

**This is the step most likely to ship a subtle double-inset.** Each of these three screens currently owns the safe-area inset itself via `paddingTop: insets.top + 10`. The app bar now owns it. Each must switch to the shared offset, which already includes the inset.

- [ ] **Step 1: Update all three screens**

In each of the three files, add the import:

```tsx
import { appTopBarContentOffset } from '../../src/components/navigation/appTopBarMetrics';
```

and replace the ScrollView's `contentContainerStyle` padding:

```tsx
contentContainerStyle={{ paddingTop: appTopBarContentOffset(insets.top) + 10, paddingBottom: 120 }}
```

Keep the existing `useSafeAreaInsets()` call in each file — the offset helper needs `insets.top` as its argument.

- [ ] **Step 2: Typecheck and run the suite**

Run: `npm run typecheck && npm run test:ci`
Expected: both clean.

- [ ] **Step 3: Verify every tab**

Run: `npm run ios`
Walk all four tabs. Expected on each: the bar is present, the first content element sits just below it, and there is no double gap. Compare the top gap on Insights against Journal — they must match.

- [ ] **Step 4: Commit**

```bash
git add "app/(tabs)/insights.tsx" "app/(tabs)/parts.tsx" "app/(tabs)/mentions.tsx"
git commit -m "fix(tabs): pad content below the shared app top bar"
```

---

## Phase 3 — Activity Drawer and Peek

### Task 9: Pure drawer state

**Files:**
- Create: `src/components/navigation/activityDrawerState.ts`
- Test: `src/components/navigation/__tests__/activityDrawerState.test.ts`

**Interfaces:**
- Consumes: `PipelineJob`, `ENTRY_STAGES` and `stagesFor` from `src/data/pipeline.ts`.
- Produces: `shouldShowPeek(inFlightCount, isRecording)`, `peekSummary(jobs)`, `ACTIVITY_DRAWER_MAX_ROWS`. Task 10 and 11 render from these.

**The rank rule:** recording outranks processing for the full-width surface. While a take is live, the bottom `RecordingSheet` keeps its peek and the processing strip collapses to the `ProcessingRing` already on the activity button. The drawer stays one tap away; it just stops occupying a strip. This guarantees at most one full-width persistent surface at any moment.

- [ ] **Step 1: Write the failing test**

Create `src/components/navigation/__tests__/activityDrawerState.test.ts`:

```ts
import {
  shouldShowPeek,
  peekSummary,
  ACTIVITY_DRAWER_MAX_ROWS,
} from '../activityDrawerState';
import type { PipelineJob } from '../../../data/pipeline';

const job = (over: Partial<PipelineJob> = {}): PipelineJob => ({
  id: 'e1',
  type: 'entry',
  title: 'Voice entry',
  state: 'running',
  stageIndex: 2,
  stageKey: 'cleaning',
  stageProgress: 0.5,
  subIndex: 0,
  ...over,
});

describe('shouldShowPeek', () => {
  it('shows the strip when work is in flight and no take is recording', () => {
    expect(shouldShowPeek(1, false)).toBe(true);
  });

  it('hides the strip while recording, so only one full-width surface exists', () => {
    expect(shouldShowPeek(3, true)).toBe(false);
  });

  it('hides the strip when nothing is in flight', () => {
    expect(shouldShowPeek(0, false)).toBe(false);
  });

  it('hides the strip when nothing is in flight and a take is recording', () => {
    expect(shouldShowPeek(0, true)).toBe(false);
  });
});

describe('peekSummary', () => {
  it('returns null for an empty job list', () => {
    expect(peekSummary([])).toBeNull();
  });

  it('names the stage of a single job and reports no count suffix', () => {
    const summary = peekSummary([job({ stageIndex: 2 })]);
    expect(summary).not.toBeNull();
    expect(summary?.label).toBe('Tidying the words');
    expect(summary?.count).toBe(1);
    expect(summary?.progress).toBeGreaterThan(0);
    expect(summary?.progress).toBeLessThanOrEqual(1);
  });

  it('uses the first job for the label and reports the full count', () => {
    const summary = peekSummary([job({ id: 'a', stageIndex: 3 }), job({ id: 'b' })]);
    expect(summary?.label).toBe('Listening for parts');
    expect(summary?.count).toBe(2);
  });

  it('clamps a stage index above the last stage', () => {
    const summary = peekSummary([job({ stageIndex: 999 })]);
    expect(summary?.label).toBe('Weaving connections');
  });

  it('clamps a negative stage index to the first stage', () => {
    const summary = peekSummary([job({ stageIndex: -4 })]);
    expect(summary?.label).toBe('Transcribing');
  });

  it('exposes a row cap for the expanded drawer', () => {
    expect(ACTIVITY_DRAWER_MAX_ROWS).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/components/navigation/__tests__/activityDrawerState.test.ts`
Expected: FAIL — `Cannot find module '../activityDrawerState'`.

- [ ] **Step 3: Write the implementation**

Create `src/components/navigation/activityDrawerState.ts`:

```ts
import { jobProgress, stagesFor, type PipelineJob } from '../../data/pipeline';

/** How many job rows the expanded drawer shows before deferring to /activity. */
export const ACTIVITY_DRAWER_MAX_ROWS = 4;

/** What the one-line peek strip renders. */
export interface PeekSummary {
  /** The gentle, user-facing name of the leading job's current stage. */
  label: string;
  /** 0-1 fill for the leading job. */
  progress: number;
  /** How many jobs are in flight in total. */
  count: number;
}

/**
 * Whether the full-width peek strip should be on screen.
 *
 * Recording OUTRANKS processing for the full-width surface: while a take is live
 * the bottom recording sheet owns that role, and processing collapses to the
 * ProcessingRing on the activity button. The drawer is still one tap away. This
 * keeps at most ONE full-width persistent surface on screen at a time.
 */
export function shouldShowPeek(inFlightCount: number, isRecording: boolean): boolean {
  if (isRecording) return false;
  return inFlightCount > 0;
}

/**
 * Summarise the in-flight queue for the strip. The leading job supplies the label
 * and the fill; the rest only contribute to the count, because a single line
 * cannot honestly represent several different stages at once.
 */
export function peekSummary(jobs: readonly PipelineJob[]): PeekSummary | null {
  const lead = jobs[0];
  if (!lead) return null;
  const stages = stagesFor(lead);
  const index = Math.min(Math.max(lead.stageIndex, 0), stages.length - 1);
  return {
    label: stages[index].gentle,
    progress: jobProgress(lead),
    count: jobs.length,
  };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx jest src/components/navigation/__tests__/activityDrawerState.test.ts --coverage --collectCoverageFrom='src/components/navigation/activityDrawerState.ts'`
Expected: PASS at 100%.

If the `label` assertions fail, read the `gentle` values in `ENTRY_STAGES` (`src/data/pipeline.ts`) and correct the **test expectations** to match the real stage names — the source of truth is the pipeline definition, not this plan.

- [ ] **Step 5: Commit**

```bash
git add src/components/navigation/activityDrawerState.ts src/components/navigation/__tests__/activityDrawerState.test.ts
git commit -m "feat(navigation): add pure activity peek and drawer state"
```

---

### Task 10: Peek strip and drawer components

**Files:**
- Create: `src/components/navigation/ActivityPeekStrip.tsx`
- Create: `src/components/navigation/ActivityDrawer.tsx`

**Interfaces:**
- Consumes: `PeekSummary`, `ACTIVITY_DRAWER_MAX_ROWS` (Task 9); existing `JobStatusCard` from `src/components/activity/JobStatusCard.tsx`.
- Produces: `stageForJob(job): PipelineStage` added to `activityDrawerState.ts`, plus `<ActivityPeekStrip summary onPress expanded />` and `<ActivityDrawer open jobs onOpenJob onSeeAll />`. Task 11 mounts both.

- [ ] **Step 0: Add `stageForJob` and remove the clamp duplication**

`JobStatusCard` declares `{ job: PipelineJob; stage: PipelineStage }` — it needs the resolved stage, not just the job. Resolving it requires the same index clamp `peekSummary` already performs, and putting that arithmetic in a `.tsx` would violate the repo convention that decision logic lives in covered `.ts`. So extract it once and reuse it in both places.

In `src/components/navigation/activityDrawerState.ts`, add this export and refactor `peekSummary` to call it:

```ts
import { jobProgress, stagesFor, type PipelineJob, type PipelineStage } from '../../data/pipeline';

/**
 * The stage a job is currently on, with its index clamped into range.
 *
 * Shared by the peek strip (which needs the stage's gentle label) and the drawer
 * rows (JobStatusCard requires the resolved stage). Extracted so the clamp exists
 * in exactly one place: jobProgress performs the same clamp internally but returns
 * only a number, so without this the label and the progress bar beside it could
 * silently disagree if that rule ever changed.
 */
export function stageForJob(job: PipelineJob): PipelineStage {
  const stages = stagesFor(job);
  const index = Math.min(Math.max(job.stageIndex, 0), stages.length - 1);
  return stages[index];
}
```

Then `peekSummary`'s body becomes:

```ts
export function peekSummary(jobs: readonly PipelineJob[]): PeekSummary | null {
  const lead = jobs[0];
  if (!lead) return null;
  return {
    label: stageForJob(lead).gentle,
    progress: jobProgress(lead),
    count: jobs.length,
  };
}
```

Add these cases to `src/components/navigation/__tests__/activityDrawerState.test.ts` so the new export stays at 100%:

```ts
describe('stageForJob', () => {
  it('returns the stage at the job\'s current index', () => {
    expect(stageForJob(job({ stageIndex: 2 })).gentle).toBe('Tidying the words');
  });

  it('clamps an index above the last stage', () => {
    expect(stageForJob(job({ stageIndex: 999 })).gentle).toBe('Weaving connections');
  });

  it('clamps a negative index to the first stage', () => {
    expect(stageForJob(job({ stageIndex: -4 })).gentle).toBe('Transcribing');
  });
});
```

Import `stageForJob` in the test file's existing import list. The existing `peekSummary` tests must all still pass unchanged — that is the proof the refactor preserved behaviour.

- [ ] **Step 1: Write the strip**

Create `src/components/navigation/ActivityPeekStrip.tsx`:

```tsx
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { PressableSurface } from '../primitives';
import type { PeekSummary } from './activityDrawerState';

interface ActivityPeekStripProps {
  summary: PeekSummary;
  /** Toggle the drawer. */
  onPress: () => void;
  expanded: boolean;
}

/** The one-line always-visible processing strip under the app top bar. */
export function ActivityPeekStrip({ summary, onPress, expanded }: ActivityPeekStripProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const countLabel = summary.count > 1 ? ` · ${summary.count}` : '';

  return (
    <PressableSurface
      onPress={onPress}
      elevated={false}
      style={styles.strip}
      accessibilityLabel={
        expanded
          ? `Hide activity. ${summary.label}, ${summary.count} in progress`
          : `Show activity. ${summary.label}, ${summary.count} in progress`
      }
    >
      <Text style={styles.label} numberOfLines={1}>
        {summary.label}
        {countLabel}
      </Text>
      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            { width: `${Math.round(summary.progress * 100)}%` as `${number}%`, backgroundColor: colors.accent },
          ]}
        />
      </View>
      <View style={{ transform: [{ rotate: expanded ? '-90deg' : '90deg' }] }}>
        <GoodPartsIcon name="chevronRight" size={14} color={colors.textMuted} />
      </View>
    </PressableSurface>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    strip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 20,
      paddingVertical: 8,
      backgroundColor: colors.surfaceCard,
      borderBottomWidth: 1,
      borderBottomColor: colors.hairline,
    },
    label: { fontSize: 12.5, fontWeight: '600', color: colors.textSecondary, flexShrink: 1 },
    track: {
      flex: 1,
      height: 3,
      borderRadius: 2,
      backgroundColor: 'rgba(46,59,42,0.07)',
      overflow: 'hidden',
    },
    fill: { height: 3, borderRadius: 2 },
  });
```

- [ ] **Step 2: Write the drawer**

Create `src/components/navigation/ActivityDrawer.tsx`:

```tsx
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useTheme } from '../../theme/ThemeContext';
import { PressableSurface } from '../primitives';
import { JobStatusCard } from '../activity/JobStatusCard';
import { ACTIVITY_DRAWER_MAX_ROWS, stageForJob } from './activityDrawerState';
import type { PipelineJob } from '../../data/pipeline';

interface ActivityDrawerProps {
  open: boolean;
  jobs: readonly PipelineJob[];
  onOpenJob: (id: string) => void;
  onSeeAll: () => void;
}

/** Height of one collapsed job row plus its gap, used to size the open drawer. */
const ROW_HEIGHT = 78;
const FOOTER_HEIGHT = 44;

/**
 * The tap-to-expand activity panel. Deliberately NOT a gesture-driven sheet:
 * @gorhom/bottom-sheet is bottom-anchored and cannot serve a top drawer, so a
 * draggable version would mean hand-rolling snap physics and a backdrop, and a
 * downward drag near the top edge competes with the OS. Tap gives the whole
 * benefit (preview without a route push) with none of that.
 */
export function ActivityDrawer({ open, jobs, onOpenJob, onSeeAll }: ActivityDrawerProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const visible = jobs.slice(0, ACTIVITY_DRAWER_MAX_ROWS);
  const targetHeight = visible.length * ROW_HEIGHT + FOOTER_HEIGHT;

  const animatedStyle = useAnimatedStyle(() => ({
    height: withTiming(open ? targetHeight : 0, { duration: 220 }),
    opacity: withTiming(open ? 1 : 0, { duration: 160 }),
  }));

  return (
    <Animated.View style={[styles.drawer, animatedStyle]} pointerEvents={open ? 'auto' : 'none'}>
      {visible.map((job) => (
        <PressableSurface
          key={job.id}
          elevated={false}
          onPress={() => onOpenJob(job.id)}
          accessibilityLabel={`Open background job: ${job.title}`}
        >
          <JobStatusCard job={job} stage={stageForJob(job)} />
        </PressableSurface>
      ))}
      <PressableSurface
        elevated={false}
        onPress={onSeeAll}
        style={styles.footer}
        accessibilityLabel="See all activity"
      >
        <Text style={styles.footerText}>See all activity</Text>
      </PressableSurface>
    </Animated.View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    drawer: {
      overflow: 'hidden',
      backgroundColor: colors.surfaceCard,
      borderBottomWidth: 1,
      borderBottomColor: colors.hairline,
    },
    footer: { height: 44, alignItems: 'center', justifyContent: 'center' },
    footerText: { fontSize: 13, fontWeight: '600', color: colors.accentDeep },
  });
```

- [ ] **Step 3: Typecheck**

Run: `npm run typecheck && npx jest src/components/navigation/__tests__/activityDrawerState.test.ts --coverage --collectCoverageFrom='src/components/navigation/activityDrawerState.ts'`
Expected: typecheck clean; all `activityDrawerState` tests pass, including the pre-existing `peekSummary` cases unchanged, at 100% coverage.

- [ ] **Step 4: Commit**

```bash
git add src/components/navigation/ActivityPeekStrip.tsx src/components/navigation/ActivityDrawer.tsx
git commit -m "feat(navigation): add the activity peek strip and drawer"
```

---

### Task 11: Mount the drawer in the app top bar

**Files:**
- Modify: `src/components/navigation/AppTopBar.tsx`

- [ ] **Step 1: Add state and render the strip plus drawer**

Rewrite `AppTopBar.tsx`'s body so the bar owns drawer state and stacks strip and drawer beneath the row:

```tsx
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { useRevenueCat } from '../../revenuecat/provider';
import { useRecording } from '../recording/RecordingProvider';
import { selectPartitionedJobs } from '../../store/journalStoreSelectors';
import { LogoMark } from '../primitives';
import { JournalTopBarActions } from '../journal/JournalTopBarActions';
import { usePipelineJobsContext } from './PipelineJobsProvider';
import { APP_TOP_BAR_HEIGHT } from './appTopBarMetrics';
import { ActivityPeekStrip } from './ActivityPeekStrip';
import { ActivityDrawer } from './ActivityDrawer';
import { peekSummary, shouldShowPeek } from './activityDrawerState';

export function AppTopBar() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { isPro } = useRevenueCat();
  const { showPaywall, recording } = useRecording();
  const jobs = usePipelineJobsContext();
  const { inFlight, failedCount, activityCount } = selectPartitionedJobs(jobs);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const showPeek = shouldShowPeek(inFlight.length, recording);
  const summary = peekSummary(inFlight);
  // Collapse the drawer whenever the peek is not eligible, so it can't be left
  // open behind a recording take.
  const open = drawerOpen && showPeek;

  const goToJob = (id: string) => {
    setDrawerOpen(false);
    router.push({ pathname: '/activity/[id]', params: { id } });
  };
  const goToActivity = () => {
    setDrawerOpen(false);
    router.push('/activity');
  };

  return (
    <View style={[styles.bar, { paddingTop: insets.top, backgroundColor: colors.background }]}>
      <View style={styles.row}>
        <LogoMark />
        <View style={{ flex: 1 }} />
        <JournalTopBarActions
          isPro={isPro}
          activityCount={activityCount}
          inFlightCount={inFlight.length}
          failedCount={failedCount}
          onOpenPro={showPaywall}
          onOpenSettings={() => router.push('/settings')}
          onOpenActivity={() => (showPeek ? setDrawerOpen((v) => !v) : goToActivity())}
        />
      </View>
      {showPeek && summary && (
        <ActivityPeekStrip
          summary={summary}
          expanded={open}
          onPress={() => setDrawerOpen((v) => !v)}
        />
      )}
      <ActivityDrawer open={open} jobs={inFlight} onOpenJob={goToJob} onSeeAll={goToActivity} />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 },
  row: {
    height: APP_TOP_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
});
```

Note the `height` moved off the outer `View` onto the row: the bar must now grow to fit the strip and drawer, while screen content still offsets by the fixed `APP_TOP_BAR_HEIGHT` so the feed does not jump when work starts. The strip and drawer overlay the content below.

- [ ] **Step 2: Typecheck and run the suite**

Run: `npm run typecheck && npm run test:ci`
Expected: both clean.

- [ ] **Step 3: Verify the full behaviour**

Run: `npm run ios`

Check each of these:
1. With nothing processing: no strip, activity button pushes `/activity` as before.
2. Record an entry, then switch to Insights: the strip is visible there too, naming the current stage.
3. Tap the strip: the drawer expands with job rows and a "See all activity" footer. Tap again: it collapses.
4. Tap a job row: navigates to `/activity/[id]` and the drawer closes.
5. Start a new recording while an entry is still processing: the strip disappears, the `ProcessingRing` remains on the activity button, and only the bottom recording sheet is full-width.
6. Stop recording: the strip returns.

- [ ] **Step 4: Commit**

```bash
git add src/components/navigation/AppTopBar.tsx
git commit -m "feat(navigation): open the activity drawer from the app top bar"
```

---

### Task 12: Retire the duplicate activity count, and tell the user what the button will do

**Files:**
- Modify: `src/components/navigation/activityDrawerState.ts`
- Modify: `src/components/navigation/__tests__/activityDrawerState.test.ts`
- Modify: `src/components/journal/journalTopBarSelectors.ts`
- Modify: `src/components/journal/__tests__/journalTopBarSelectors.test.ts`
- Modify: `src/components/journal/JournalTopBarActions.tsx`
- Modify: `src/components/primitives/IconButton.tsx`
- Modify: `src/components/navigation/AppTopBar.tsx`

Two problems, both on the same control.

**First**, the `ProcessingRing` is driven by `inFlightCount` while the numeric badge on the **same** `IconButton` is driven by `activityCount`. Two different counts on one control. Now that the strip carries the in-flight count, the numeric badge should mean one thing: **work that needs the user**, i.e. failures.

**Second** (raised by the Task 11 review): Task 11 gave that button dual behaviour — it toggles the drawer when the peek is eligible, and navigates to `/activity` otherwise. But its accessibility label comes from `activityBadgeCopy`, which is built purely from counts and has no idea which mode it is in. A screen-reader user is told the same thing whether the button will expand a panel in place or leave the screen entirely. The peek strip already announces "Show activity" / "Hide activity" correctly; the button must too.

- [ ] **Step 1: Add the mode resolver**

The choice between the three announcements is decision logic, so it belongs in a covered `.ts`, not in the component. Add to `src/components/navigation/activityDrawerState.ts`:

```ts
/** What the activity control will do when tapped, which is what its label must announce. */
export type ActivityControlMode = 'navigate' | 'expanded' | 'collapsed';

/**
 * Resolve what the activity button currently does.
 *
 * Task 11 gave that one control two behaviours: while the peek is eligible it
 * toggles the drawer in place, otherwise it navigates to the activity screen.
 * A screen reader has no way to tell those apart from the icon, so the label has
 * to say which one is about to happen.
 */
export function activityControlMode(showPeek: boolean, open: boolean): ActivityControlMode {
  if (!showPeek) return 'navigate';
  return open ? 'expanded' : 'collapsed';
}
```

Add to `src/components/navigation/__tests__/activityDrawerState.test.ts`, importing `activityControlMode`:

```ts
describe('activityControlMode', () => {
  it('navigates when the peek is not eligible', () => {
    expect(activityControlMode(false, false)).toBe('navigate');
  });

  it('navigates even if a stale open flag is set, because the drawer cannot show', () => {
    expect(activityControlMode(false, true)).toBe('navigate');
  });

  it('reports collapsed when the peek is eligible and the drawer is shut', () => {
    expect(activityControlMode(true, false)).toBe('collapsed');
  });

  it('reports expanded when the peek is eligible and the drawer is open', () => {
    expect(activityControlMode(true, true)).toBe('expanded');
  });
});
```

- [ ] **Step 2: Make the label describe the action**

Replace `src/components/journal/journalTopBarSelectors.ts` with:

```ts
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
```

Replace the body of `src/components/journal/__tests__/journalTopBarSelectors.test.ts` with:

```ts
import { activityBadgeCopy } from '../journalTopBarSelectors';

describe('activityBadgeCopy', () => {
  it('says just "Activity" when navigating with nothing outstanding', () => {
    expect(activityBadgeCopy(0, 0, 0, 'navigate')).toBe('Activity');
  });

  it('names in-flight work when navigating', () => {
    expect(activityBadgeCopy(2, 2, 0, 'navigate')).toBe('Activity, 2 in progress');
  });

  it('uses the singular verb for one failure', () => {
    expect(activityBadgeCopy(1, 0, 1, 'navigate')).toBe('Activity, 1 needs attention');
  });

  it('uses the plural verb for several failures', () => {
    expect(activityBadgeCopy(2, 0, 2, 'navigate')).toBe('Activity, 2 need attention');
  });

  it('names both kinds of outstanding work', () => {
    expect(activityBadgeCopy(3, 2, 1, 'navigate')).toBe('Activity, 2 in progress, 1 needs attention');
  });

  it('offers to show the drawer when it is collapsed', () => {
    expect(activityBadgeCopy(2, 2, 0, 'collapsed')).toBe('Show activity, 2 in progress');
  });

  it('offers to hide the drawer when it is expanded', () => {
    expect(activityBadgeCopy(2, 2, 0, 'expanded')).toBe('Hide activity, 2 in progress');
  });

  it('still names the action when the drawer mode has no counts to report', () => {
    expect(activityBadgeCopy(0, 0, 0, 'collapsed')).toBe('Show activity');
  });
});
```

- [ ] **Step 3: Let IconButton carry expanded state**

`IconButton` currently forwards only `accessibilityLabel`, so assistive tech gets no structural signal that this control expands something. Add an optional pass-through in `src/components/primitives/IconButton.tsx` — optional so every existing caller is unaffected:

```tsx
interface IconButtonProps {
  icon: GoodPartsIconName;
  onPress: () => void;
  label: string;
  tone?: string;
  children?: ReactNode;
  /** Set only by controls that expand something in place, so VoiceOver announces the state. */
  expanded?: boolean;
}
```

Destructure `expanded` alongside the other props and add to the `TouchableOpacity`:

```tsx
      accessibilityState={expanded === undefined ? undefined : { expanded }}
```

- [ ] **Step 4: Wire the mode through, and fix the badge count**

In `src/components/journal/JournalTopBarActions.tsx`, add `activityMode: ActivityControlMode` to `JournalTopBarActionsProps` (importing the type from `../navigation/activityDrawerState`), destructure it, and change the activity block so the badge counts failures only and the label and expanded state follow the mode:

```tsx
      <View style={styles.activityWrap}>
        {inFlightCount > 0 && <ProcessingRing />}
        <IconButton
          icon="activity"
          onPress={onOpenActivity}
          label={activityBadgeCopy(activityCount, inFlightCount, failedCount, activityMode)}
          expanded={activityMode === 'navigate' ? undefined : activityMode === 'expanded'}
        >
          {failedCount > 0 && (
            <View style={styles.iconBadge}>
              <Text style={styles.iconBadgeText}>{failedCount}</Text>
            </View>
          )}
        </IconButton>
      </View>
```

In `src/components/navigation/AppTopBar.tsx`, import `activityControlMode` from `./activityDrawerState` and pass the resolved mode:

```tsx
          activityMode={activityControlMode(showPeek, open)}
```

- [ ] **Step 5: Typecheck and run the suite**

Run: `npm run typecheck && npm run test:ci`
Expected: both clean, with `activityDrawerState.ts` and `journalTopBarSelectors.ts` each still at 100% on all four coverage metrics. Both are `.ts` files under the global gate and both gained branches in this task, so check their rows in the coverage table specifically rather than trusting the aggregate.

- [ ] **Step 6: Commit**

```bash
git add src/components/navigation/activityDrawerState.ts \
        src/components/navigation/__tests__/activityDrawerState.test.ts \
        src/components/journal/journalTopBarSelectors.ts \
        src/components/journal/__tests__/journalTopBarSelectors.test.ts \
        src/components/journal/JournalTopBarActions.tsx \
        src/components/primitives/IconButton.tsx \
        src/components/navigation/AppTopBar.tsx
git commit -m "fix(navigation): count only what needs attention, and announce what the activity button does"
git checkout -- coverage/
```

---

## Deferred: Live Activity

Not in scope. It remains genuinely eligible — user-initiated (hitting record), discrete start and end (submit to enriched), not marketing, and minutes rather than the 8h-active/12h-wall-clock cap. Because the pipeline worker is server-side and survives app termination, ActivityKit push-to-start from the Cloud Run worker is the only honest way to say "this continues with the app closed." It costs a widget extension, native config, a new dev-client build, and push-token plumbing into `feeling-mindful-supabase`. Revisit once there is evidence that users leave the app mid-pipeline.

## Self-Review Notes

- **Spec coverage:** the three phases map to the three decisions taken in reasoning — one stable feed position (Tasks 1-3), app-level chrome (Tasks 4-8), drawer plus peek with the recording rank rule (Tasks 9-12). The duplicate-count defect found during grounding is Task 12.
- **Type consistency:** `buildJournalFeed` / `JournalFeedItem` (Task 1) are used unchanged in Tasks 2-3. `appTopBarContentOffset` (Task 4) is used in Tasks 7-8. `usePipelineJobsContext` (Task 5) is used in Tasks 6-7. `shouldShowPeek` / `peekSummary` / `PeekSummary` / `ACTIVITY_DRAWER_MAX_ROWS` (Task 9) are used in Tasks 10-11.
- **Known risk:** Task 8 is where a double safe-area inset would appear. Its verification step compares the top gap across tabs specifically to catch that.
- **Assumption to check on first run:** Task 9's expected stage labels are copied from `ENTRY_STAGES[].gentle` in `src/data/pipeline.ts`. If any label has since changed, fix the test expectation, not the pipeline.
