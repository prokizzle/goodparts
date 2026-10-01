/**
 * Where a tapped entry push opens (GOO-866).
 *
 * The worker's completion push is relayed through Expo (exp.host), and Expo has no
 * US-state processor terms (GOO-666 finding E4). So the push no longer names its entry:
 * its data is `{ outcome: 'completed' | 'failed' }` and nothing else. The app already
 * holds the entry list, so it picks the entry the push is about itself.
 *
 * The rule, precisely. A push is sent the moment its entry's pipeline finishes, which is
 * not always the newest entry: Retry and reanalysis finish old entries, and a long take
 * can finish after a short one recorded later. So the selection keys on when an entry
 * finished, not when it was recorded.
 *
 * 1. Finished candidates: loaded entries in the push's terminal state (`enriched` for
 *    completed, `failed` for failed), created no later than the push arrived (plus clock
 *    skew between the server and this device), whose last write (`updatedAt`, kept by the
 *    `entries_updated_at` trigger) lies within a day of the push. Open the one whose last
 *    write is nearest the push. Nearest, not latest-before: post-enrichment writes the
 *    entry again after the push (its reflection), moving `updatedAt` past it.
 * 2. Only when there is none, the snapshot predates the result (a backgrounded app has not
 *    reloaded yet). Fall back to entries still running in it, created in the same window
 *    (a day before the push up to the skew after), and open the oldest of them, since the
 *    earliest-recorded entry tends to finish first.
 * 3. With neither, open the Journal.
 *
 * Known limits. An edit after the push (a retitle) moves `updatedAt` away from the push,
 * so a sibling that finished nearby can win. Imports never push (GOO-620), but an import
 * enriched in the same minutes as a take is a finished candidate too; the journal model
 * carries no source to exclude it. Both cost a tap that opens a neighbouring entry of the
 * user's own, never anyone else's.
 *
 * A payload that still names its entry (a push sent by a worker from before this change,
 * or the retired Firebase silent push) keeps opening that entry directly.
 */
import { isRunningStatus } from '../data/pipelineUtils';
import { entryNotificationId } from './notificationConstants';

export const JOURNAL_ROUTE = '/journal';

/** How far before the push an entry may have been created and still be what it is about. */
export const ENTRY_PUSH_LOOKBACK_MS = 24 * 60 * 60 * 1000;

/** Allowance for the server's clock running ahead of the device's. */
export const ENTRY_PUSH_CLOCK_SKEW_MS = 2 * 60 * 1000;

export type EntryPushOutcome = 'completed' | 'failed';

export type EntryPushTap =
  | { kind: 'entry'; entryId: string }
  | { kind: 'latest'; outcome: EntryPushOutcome; sentAtMs: number };

/** The slice of a journal entry the selection reads. */
export interface EntryPushTapCandidate {
  id: string;
  status: string;
  createdAt?: Date;
  updatedAt?: Date;
}

const TERMINAL_STATUS: Record<EntryPushOutcome, string> = {
  completed: 'enriched',
  failed: 'failed',
};

function outcomeOf(data: unknown): EntryPushOutcome | null {
  if (!data || typeof data !== 'object') return null;
  const outcome = (data as Record<string, unknown>).outcome;
  return outcome === 'completed' || outcome === 'failed' ? outcome : null;
}

/**
 * Read a tapped notification's data. Null when it is not an entry push (a reminder,
 * or anything unrecognised), so the caller leaves the tap alone.
 */
export function entryPushTap(data: unknown, receivedAt: number | undefined): EntryPushTap | null {
  const entryId = entryNotificationId(data);
  if (entryId) return { kind: 'entry', entryId };
  const outcome = outcomeOf(data);
  if (!outcome) return null;
  return { kind: 'latest', outcome, sentAtMs: notificationDateMs(receivedAt) };
}

/** The slice of an expo-notifications response the tap reads. */
export interface EntryPushResponse {
  notification: { date?: number; request: { content: { data?: unknown } } };
}

/** A tapped notification response as an entry push, or null (see `entryPushTap`). */
export function entryPushTapFromResponse(response: EntryPushResponse | null | undefined): EntryPushTap | null {
  if (!response) return null;
  return entryPushTap(response.notification.request.content.data, response.notification.date);
}

/**
 * Below this a notification date is seconds, not milliseconds: 1e11 ms is 1973, while
 * 1e11 s is the year 5138.
 */
const SECONDS_CEILING = 1e11;

/**
 * expo-notifications' `Notification.date` in milliseconds. iOS reports seconds
 * (`timeIntervalSince1970`, NotificationRecords.swift) and Android milliseconds
 * (NotificationSerializer.java), so the unit is inferred from the magnitude. Missing or
 * not finite: now.
 */
export function notificationDateMs(date: number | undefined): number {
  if (typeof date !== 'number' || !Number.isFinite(date)) return Date.now();
  return date < SECONDS_CEILING ? date * 1000 : date;
}

function timeMs(date: Date | undefined): number | null {
  const time = date?.getTime();
  return typeof time === 'number' && Number.isFinite(time) ? time : null;
}

/** Step 1 of the header's rule: the finished entry whose last write is nearest the push. */
function nearestFinished<T extends EntryPushTapCandidate>(
  entries: readonly T[],
  outcome: EntryPushOutcome,
  sentAtMs: number,
): T | null {
  let best: T | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const entry of entries) {
    if (entry.status !== TERMINAL_STATUS[outcome]) continue;
    const created = timeMs(entry.createdAt);
    const updated = timeMs(entry.updatedAt);
    if (created === null || updated === null) continue;
    if (created > sentAtMs + ENTRY_PUSH_CLOCK_SKEW_MS) continue;
    const distance = Math.abs(updated - sentAtMs);
    if (distance > ENTRY_PUSH_LOOKBACK_MS || distance >= bestDistance) continue;
    best = entry;
    bestDistance = distance;
  }
  return best;
}

/** Step 2 of the header's rule: the oldest entry still running in a stale snapshot. */
function oldestRunning<T extends EntryPushTapCandidate>(entries: readonly T[], sentAtMs: number): T | null {
  let best: T | null = null;
  let bestAt = Number.POSITIVE_INFINITY;
  for (const entry of entries) {
    if (!isRunningStatus(entry.status)) continue;
    const created = timeMs(entry.createdAt);
    if (created === null) continue;
    if (created < sentAtMs - ENTRY_PUSH_LOOKBACK_MS || created > sentAtMs + ENTRY_PUSH_CLOCK_SKEW_MS) continue;
    if (created >= bestAt) continue;
    best = entry;
    bestAt = created;
  }
  return best;
}

/** The entry an outcome-only push is about, by the rule in this file's header. */
export function entryForPush<T extends EntryPushTapCandidate>(
  entries: readonly T[],
  outcome: EntryPushOutcome,
  sentAtMs: number,
): T | null {
  return nearestFinished(entries, outcome, sentAtMs) ?? oldestRunning(entries, sentAtMs);
}

function entryRoute(entryId: string): string {
  return `/entry/${encodeURIComponent(entryId)}`;
}

export function entryPushTapRoute(
  tap: EntryPushTap,
  entries: readonly EntryPushTapCandidate[],
): string {
  if (tap.kind === 'entry') return entryRoute(tap.entryId);
  const target = entryForPush(entries, tap.outcome, tap.sentAtMs);
  return target ? entryRoute(target.id) : JOURNAL_ROUTE;
}

interface JournalLoadStore {
  getState: () => { loadsApplied: number };
  subscribe: (listener: (state: { loadsApplied: number }) => void) => () => void;
}

function hasLoaded(state: { loadsApplied: number }): boolean {
  return state.loadsApplied > 0;
}

/**
 * Run `run` once a journal load has been applied: at once if one has, else on the first
 * state where one has. A cold start from a tap arrives before the first load, and choosing
 * from an empty list would always fall through to the Journal.
 *
 * Keyed on `loadsApplied`, not `isLoading`: a superseded load clears `isLoading` without
 * writing anything (`journalLoadUpdate.ts`), which would run this against an empty list.
 * The caller bounds the wait (`entryPushTapRouter.ts`). Returns a cancel.
 */
export function waitForJournalLoad(store: JournalLoadStore, run: () => void): () => void {
  if (hasLoaded(store.getState())) {
    run();
    return () => {};
  }
  const unsubscribe = store.subscribe((state) => {
    if (!hasLoaded(state)) return;
    unsubscribe();
    run();
  });
  return unsubscribe;
}
