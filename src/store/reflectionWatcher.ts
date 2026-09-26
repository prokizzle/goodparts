/**
 * Listens for one entry's late reflection (GOO-763; see entryReflection.ts for why it is late).
 * Subscribes to the entry's Realtime UPDATEs, whose payload is the full row, then reads the row
 * once: the reflection may have landed between the journal reload and the subscription, and
 * Realtime does not replay it. A channel that errors, times out or closes falls back to polling
 * the row, as the pipeline watcher does. Everything stops at `untilMs`, so a screen left open
 * does not hold a channel or a poll past the window. Supabase only; Firestore has no reflection.
 */
import * as Sentry from '@sentry/react-native';
import * as sb from '../supabase/journal';
import { toError } from '../utils/errors';
import { rowReflection } from './entryReflection';
import type { SessionScope } from './sessionScope';

const POLL_INTERVAL_MS = 4_000;

export interface ReflectionWatcherDeps {
  entryId: string;
  session: SessionScope;
  /** Epoch ms at which the watcher closes its channel and stops polling. */
  untilMs: number;
  /**
   * Writes the reflection to the store, or clears it when undefined: a reanalysis can leave the
   * entry with none. Expected to skip a write that changes nothing.
   */
  applyReflection: (reflection: string | undefined) => void;
}

export function createReflectionWatcher(deps: ReflectionWatcherDeps): () => void {
  const { entryId, session } = deps;
  let stopped = false;
  let unsub: (() => void) | null = null;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let polling = false;
  // Rows seen so far. A direct read (seed or poll tick) drops its result if a Realtime row
  // landed while it was out: that row is at least as fresh.
  let revision = 0;

  const stopPolling = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    clearTimeout(deadline);
    stopPolling();
    unsub?.();
    unsub = null;
  };
  const deadline = setTimeout(stop, Math.max(0, deps.untilMs - Date.now()));

  const feed = (row: { reflection?: string | null } | null) => {
    if (stopped || !row || !session.isCurrent()) return;
    revision += 1;
    // A payload without the column says nothing about it; null or blank says there is none.
    if (row.reflection === undefined) return;
    deps.applyReflection(rowReflection(row));
  };

  const report = (e: unknown, flow: string) => {
    Sentry.captureException(toError(e), { tags: { flow, entryId } });
  };

  const read = async (flow: string) => {
    const before = revision;
    try {
      const row = await sb.getEntryStatus(entryId);
      if (revision === before) feed(row);
    } catch (e) {
      report(e, flow);
    }
  };

  const tick = async () => {
    if (polling) return;
    if (!session.isCurrent()) return stop();
    polling = true;
    await read('reflectionPoll');
    polling = false;
  };

  const startPolling = () => {
    if (pollTimer || stopped || !session.isCurrent()) return;
    pollTimer = setInterval(() => void tick(), POLL_INTERVAL_MS);
  };

  void sb
    .subscribeEntryStatus(
      entryId,
      (row) => {
        // A row proves the channel is alive again, so a poll it started is no longer needed.
        stopPolling();
        feed(row);
      },
      startPolling,
    )
    .then(async (u) => {
      if (stopped) {
        u();
        return;
      }
      unsub = u;
      await read('reflectionSeed');
    })
    .catch((e) => {
      report(e, 'reflectionWatcher');
      startPolling();
    });

  return stop;
}
