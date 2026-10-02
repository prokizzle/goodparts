import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { effectiveEntryStatuses } from '../components/foregroundHandoff/foregroundHandoffState';
import {
  INITIAL_ENTRY_COMPLETION_STATE,
  entryCompletionReducer,
} from '../components/journal/entryCompletion/entryCompletionState';
import {
  completionSummaryFor,
  phase2ItemsFor,
  type CompletionEntry,
} from '../components/journal/entryCompletion/entryCompletionView';
import type { CompletionSummary } from '../components/journal/entryCompletion/entryChangeSummary';
import { promptContentKey, type NameSource, type NoveltyPrompt } from '../components/journal/entryCompletion/promptNovelty';
import type { EntryFindings } from '../supabase/entryFindingsMapper';
import { useAppActive } from './useAppActive';
import { useEntryCompletionFeedback } from './useEntryCompletionFeedback';
import { useEntryFindingsRefetch } from './useEntryFindingsRefetch';
import { isSameAccount } from './useResetOnAccountChange';

export interface EntryCompletionInput {
  /** Supabase only: off, the hook watches nothing and shows nothing. */
  enabled: boolean;
  entries: readonly CompletionEntry[];
  pipelineStatuses: Readonly<Record<string, { status: string; finishedAt?: number } | undefined>>;
  serverPrompts: readonly NoveltyPrompt[];
  parts: readonly NameSource[];
  mentions: readonly NameSource[];
  /** accountDataKey(uid, accountDataGeneration): a change clears the card and its snapshot. */
  accountKey: string | null;
  isFocused: boolean;
  takeInFlight: boolean;
  loadFindings: (entryId: string) => Promise<EntryFindings | null>;
}

export interface EntryCompletionCardView {
  entryId: string;
  summary: CompletionSummary;
}

export interface EntryCompletion {
  /** Null until the first read settles: an import's card is dropped there, unseen. */
  card: EntryCompletionCardView | null;
  dismiss: () => void;
  /** The entry was opened by another route: its card goes, whether or not it is showing yet. */
  dismissEntry: (entryId: string) => void;
}

/**
 * Home's "what this entry found" card (GOO-911, decision 033): appears when a take finishes in
 * this session and its first read settles, fills in over the watch window, and goes on tap, ×,
 * the next take, an account change, or a blur after it was seen with the window closed. None is
 * made while a take is in flight, and none for an import. Session-scoped, never persisted.
 */
export function useEntryCompletionCard(input: EntryCompletionInput): EntryCompletion {
  const { enabled, entries, pipelineStatuses, serverPrompts, parts, mentions, isFocused, takeInFlight, accountKey } = input;
  const [state, dispatch] = useReducer(entryCompletionReducer, INITIAL_ENTRY_COMPLETION_STATE);
  const appActive = useAppActive();
  const homeActive = isFocused && appActive;
  const { card } = state;

  // Read at transition time, not on every change of these.
  const latest = useRef({ pipelineStatuses, serverPrompts, homeActive, takeInFlight });
  latest.current = { pipelineStatuses, serverPrompts, homeActive, takeInFlight };
  const statuses = useMemo(() => effectiveEntryStatuses(entries, pipelineStatuses), [entries, pipelineStatuses]);
  const latestStatuses = useRef(statuses);
  latestStatuses.current = statuses;
  useEffect(() => {
    if (!enabled) return;
    const now = latest.current;
    dispatch({
      type: 'statuses',
      statuses,
      finishedAt: Object.fromEntries(Object.entries(now.pipelineStatuses).map(([id, s]) => [id, s?.finishedAt])),
      nowMs: Date.now(),
      promptKeys: now.serverPrompts.map(promptContentKey),
      homeActive: now.homeActive,
      takeInFlight: now.takeInFlight,
    });
  }, [enabled, statuses]);

  const dismiss = useCallback(() => dispatch({ type: 'dismiss' }), []);
  const dismissEntry = useCallback((entryId: string) => dispatch({ type: 'dismissEntry', entryId }), []);

  // An account change clears the card. The same account with new data (a generation bump, such
  // as a deferred merge claim landing) keeps the current statuses as the baseline, so an entry in
  // flight across it still finishes into a card; another account starts from nothing.
  const seenKey = useRef(accountKey);
  useEffect(() => {
    if (seenKey.current === accountKey) return;
    const sameAccount = isSameAccount(seenKey.current, accountKey);
    seenKey.current = accountKey;
    dispatch({ type: 'reset', baseline: sameAccount && enabled ? latestStatuses.current : null });
  }, [accountKey, enabled]);

  // The next take replaces the card: it goes when one starts, and the take's own finish brings the next.
  const hadTake = useRef(takeInFlight);
  useEffect(() => {
    if (takeInFlight && !hadTake.current) dispatch({ type: 'dismiss' });
    hadTake.current = takeInFlight;
  }, [takeInFlight]);

  const wasFocused = useRef(isFocused);
  useEffect(() => {
    if (wasFocused.current && !isFocused) dispatch({ type: 'homeBlurred' });
    wasFocused.current = isFocused;
  }, [isFocused]);

  // The window closing, on the foreground clock: JS timers do not run in the background.
  const entryId = card?.entryId ?? null;
  const windowEndsAtMs = card?.windowEndsAtMs ?? null;
  const windowClosed = card?.windowClosed ?? true;
  useEffect(() => {
    if (entryId === null || windowEndsAtMs === null || windowClosed || !appActive) return undefined;
    const timer = setTimeout(
      () => dispatch({ type: 'windowClosed', entryId }),
      Math.max(0, windowEndsAtMs - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [entryId, windowEndsAtMs, windowClosed, appActive]);

  // Shown on a focused, active Home with the window closed: the next blur takes it away.
  const seenFinal = card?.seenFinal ?? false;
  useEffect(() => {
    if (entryId !== null && windowClosed && !seenFinal && homeActive) dispatch({ type: 'seenFinal', entryId });
  }, [entryId, windowClosed, seenFinal, homeActive]);

  const storeEntry = card ? entries.find((e) => e.id === card.entryId) : undefined;
  const reflection = storeEntry?.analysis?.reflection ?? null;
  useEntryFindingsRefetch({ card, dispatch, appActive, loadFindings: input.loadFindings, serverPrompts, reflection });

  const viewInput = card ? { card, serverPrompts, parts, mentions, storeEntry } : null;
  const items = viewInput ? phase2ItemsFor(viewInput) : null;
  // Nothing buzzes or speaks while a take is in flight: it would land in the recording.
  useEntryCompletionFeedback(card, items, homeActive && !takeInFlight, dispatch);

  // Shown once the first read settles, with the haptic: the read is what tells a take from an import.
  const shown = viewInput !== null && viewInput.card.loadState !== 'loading';
  const view = shown ? { entryId: viewInput.card.entryId, summary: completionSummaryFor(viewInput) } : null;
  return { card: view, dismiss, dismissEntry };
}
