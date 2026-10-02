import { useCallback, useEffect, useRef, type Dispatch } from 'react';
import * as Sentry from '@sentry/react-native';
import type { EntryFindings } from '../supabase/entryFindingsMapper';
import type { CompletionCard, EntryCompletionEvent } from '../components/journal/entryCompletion/entryCompletionState';
import {
  LATE_TIMER_GRACE_MS,
  canFetch,
  remainingRefetchDelays,
} from '../components/journal/entryCompletion/refetchSchedule';

/** One completion of one entry: an entry analysed again is a new one. */
function completionKey(card: CompletionCard): string {
  return `${card.entryId}@${card.enrichedAtMs}`;
}

export interface EntryFindingsRefetchInput {
  card: CompletionCard | null;
  dispatch: Dispatch<EntryCompletionEvent>;
  appActive: boolean;
  loadFindings: (entryId: string) => Promise<EntryFindings | null>;
  /** The store's prompt list. A new identity is the debounced prompt sync landing: read again. */
  serverPrompts: unknown;
  /** The store's reflection for the card's entry. A change means post-enrichment wrote it. */
  reflection: string | null;
}

/**
 * Reads the card's entry when it appears, then again as late data may have landed (GOO-911,
 * decision 033): on a prompt sync, on a reflection change, at the fallback offsets, and once on
 * return to the foreground. Single-flight with one trailing re-run, capped per card, nothing after
 * the window closes but the first read, and nothing while the app is in the background, whatever
 * asks. A result lands only on the completion that asked for it: an entry analysed again has a
 * fresh card, which a slow read from the last one must not fill, fail or dismiss.
 */
export function useEntryFindingsRefetch({
  card,
  dispatch,
  appActive,
  loadFindings,
  serverPrompts,
  reflection,
}: EntryFindingsRefetchInput): void {
  const cardRef = useRef(card);
  cardRef.current = card;
  const activeRef = useRef(appActive);
  activeRef.current = appActive;
  const cardKey = card ? completionKey(card) : null;
  const inFlight = useRef<string | null>(null);
  const trailing = useRef(false);
  const started = useRef({ key: null as string | null, count: 0 });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const fetchNow = useCallback(
    (graceMs = 0): void => {
      const current = cardRef.current;
      if (!mounted.current || current === null || !activeRef.current) return;
      const key = completionKey(current);
      const count = started.current.key === key ? started.current.count : 0;
      if (!canFetch(count, current.windowEndsAtMs, Date.now(), graceMs)) return;
      const { entryId } = current;
      if (inFlight.current === entryId) {
        trailing.current = true;
        return;
      }
      inFlight.current = entryId;
      trailing.current = false;
      started.current = { key, count: count + 1 };
      const stillAsked = () => cardRef.current !== null && completionKey(cardRef.current) === key;
      loadFindings(entryId)
        .then(
          (findings) => {
            if (stillAsked()) dispatch({ type: 'findingsLoaded', entryId, findings });
          },
          (e: unknown) => {
            // Tagged by flow only: no entry id, no content, no breadcrumb.
            Sentry.captureException(e, { tags: { flow: 'entryCompletionFindings' } });
            if (stillAsked()) dispatch({ type: 'findingsFailed', entryId });
          },
        )
        .finally(() => {
          if (inFlight.current !== entryId) return;
          inFlight.current = null;
          if (!trailing.current) return;
          trailing.current = false;
          fetchNow();
        });
    },
    [dispatch, loadFindings],
  );

  // The phase-1 read, when a card appears (or the same entry finishes again).
  useEffect(() => {
    if (cardKey !== null) fetchNow();
  }, [cardKey, fetchNow]);

  // Event-driven reads: the prompt sync landing, the reflection arriving.
  const seenPrompts = useRef(serverPrompts);
  const seenReflection = useRef(reflection);
  useEffect(() => {
    const changed = seenPrompts.current !== serverPrompts || seenReflection.current !== reflection;
    seenPrompts.current = serverPrompts;
    seenReflection.current = reflection;
    if (changed) fetchNow();
  }, [serverPrompts, reflection, fetchNow]);

  // Fallback reads at fixed offsets, only while the app is in the foreground.
  useEffect(() => {
    const current = cardRef.current;
    if (cardKey === null || current === null || !appActive) return undefined;
    const timers = remainingRefetchDelays(current.enrichedAtMs, Date.now())
      .map((delay) => setTimeout(() => fetchNow(LATE_TIMER_GRACE_MS), delay));
    return () => timers.forEach(clearTimeout);
  }, [cardKey, appActive, fetchNow]);

  // One read on return to the foreground, if the window is still open.
  const wasActive = useRef(appActive);
  useEffect(() => {
    const resumed = !wasActive.current && appActive;
    wasActive.current = appActive;
    if (resumed) fetchNow(LATE_TIMER_GRACE_MS);
  }, [appActive, fetchNow]);
}
