/**
 * Home's entry completion card, as a session-scoped state machine (GOO-911, decision 033).
 * Nothing here is persisted: a relaunch starts with no card.
 *
 * A card appears on decision 016's transition rule: an entry id seen in the previous status
 * snapshot in a non-enriched state, now 'enriched'. The first snapshot only records statuses, so
 * an entry already done at launch never shows a card. Only the latest completion has a card.
 * None is made while a take is in flight (that take's own finish brings the next), and the first
 * read drops the card for an imported or backdated entry, which was not recorded here.
 */
import { findNewlyEnriched } from '../../foregroundHandoff/foregroundHandoffState';
import type { EntryFindings } from '../../../supabase/entryFindingsMapper';
import type { FindingsLoadState, Phase2Key } from './entryChangeSummary';
import { WATCH_WINDOW_MS } from './refetchSchedule';

export interface CompletionCard {
  entryId: string;
  enrichedAtMs: number;
  windowEndsAtMs: number;
  /** Content keys of the server prompts at 'enriched', the baseline "new prompts" is measured from. */
  baselinePromptKeys: readonly string[];
  findings: EntryFindings | null;
  loadState: FindingsLoadState;
  windowClosed: boolean;
  /** Shown on a focused, active Home after the window closed: the next blur dismisses it. */
  seenFinal: boolean;
  /** Home was focused and the app active at completion, so the card may buzz and speak. When it
   *  was not, decision 016's banner has already spoken, and the card appears silently. */
  feedbackEligible: boolean;
  phase1Given: boolean;
  spokenPhase2: readonly Phase2Key[];
  phase2Announcements: number;
}

export interface EntryCompletionState {
  /** Null until the first snapshot, so nothing done at launch counts as a transition. */
  previousStatuses: Readonly<Record<string, string>> | null;
  card: CompletionCard | null;
}

export type EntryCompletionEvent =
  | {
      type: 'statuses';
      /** Effective statuses in the store's entry order, newest first. */
      statuses: Readonly<Record<string, string>>;
      finishedAt: Readonly<Record<string, number | undefined>>;
      nowMs: number;
      promptKeys: readonly string[];
      /** Home is focused and the app is active. */
      homeActive: boolean;
      /** A take is recording or being sent: no card, and no haptic or speech into it. */
      takeInFlight: boolean;
    }
  | { type: 'findingsLoaded'; entryId: string; findings: EntryFindings | null }
  | { type: 'findingsFailed'; entryId: string }
  | { type: 'windowClosed'; entryId: string }
  | { type: 'seenFinal'; entryId: string }
  /** `keys`: late items already present, spoken with phase 1 rather than as an update. */
  | { type: 'phase1Given'; entryId: string; keys: readonly Phase2Key[] }
  | { type: 'phase2Spoken'; entryId: string; keys: readonly Phase2Key[] }
  | { type: 'homeBlurred' }
  | { type: 'dismiss' }
  /** The entry was opened by another route: its card has done its job. */
  | { type: 'dismissEntry'; entryId: string }
  /** An account change. `baseline` keeps the current statuses when the account is the same one
   *  (its data generation moved), so an entry in flight still finishes into a card; null for a
   *  different account, whose statuses must not be compared with the last one's. */
  | { type: 'reset'; baseline: Readonly<Record<string, string>> | null };

export const INITIAL_ENTRY_COMPLETION_STATE: EntryCompletionState = { previousStatuses: null, card: null };

function sameStatuses(a: Readonly<Record<string, string>> | null, b: Readonly<Record<string, string>>): boolean {
  if (a === null) return false;
  const keys = Object.keys(b);
  return keys.length === Object.keys(a).length && keys.every((k) => a[k] === b[k]);
}

function newCard(entryId: string, event: Extract<EntryCompletionEvent, { type: 'statuses' }>): CompletionCard {
  const enrichedAtMs = event.finishedAt[entryId] ?? event.nowMs;
  const windowEndsAtMs = enrichedAtMs + WATCH_WINDOW_MS;
  return {
    entryId,
    enrichedAtMs,
    windowEndsAtMs,
    baselinePromptKeys: event.promptKeys,
    findings: null,
    loadState: 'loading',
    // Found after its window (the app was away while it finished): nothing more is coming.
    windowClosed: windowEndsAtMs <= event.nowMs,
    seenFinal: false,
    feedbackEligible: event.homeActive,
    phase1Given: !event.homeActive,
    spokenPhase2: [],
    phase2Announcements: 0,
  };
}

function onStatuses(
  state: EntryCompletionState,
  event: Extract<EntryCompletionEvent, { type: 'statuses' }>,
): EntryCompletionState {
  if (sameStatuses(state.previousStatuses, event.statuses)) return state;
  // Keys keep the store's order, newest entry first, so the first is the latest completion.
  const [latest] = findNewlyEnriched(state.previousStatuses, event.statuses);
  return {
    previousStatuses: event.statuses,
    card: latest === undefined || event.takeInFlight ? state.card : newCard(latest, event),
  };
}

function withCard(
  state: EntryCompletionState,
  entryId: string,
  update: (card: CompletionCard) => CompletionCard | null,
): EntryCompletionState {
  if (state.card?.entryId !== entryId) return state;
  return { ...state, card: update(state.card) };
}

export function entryCompletionReducer(
  state: EntryCompletionState,
  event: EntryCompletionEvent,
): EntryCompletionState {
  switch (event.type) {
    case 'statuses':
      return onStatuses(state, event);
    case 'findingsLoaded':
      // Null: the entry is gone (deleted, or not this account's), so there is nothing to show.
      // Not a take: an import or a backdated entry finishing is not something just recorded.
      return withCard(state, event.entryId, (c) =>
        event.findings === null || !event.findings.fromTake
          ? null
          : { ...c, findings: event.findings, loadState: 'ready' });
    case 'findingsFailed':
      // A failed refetch keeps what an earlier read found; only a failed first read shows it.
      return withCard(state, event.entryId, (c) => ({ ...c, loadState: c.findings ? 'ready' : 'failed' }));
    case 'windowClosed':
      return withCard(state, event.entryId, (c) => ({ ...c, windowClosed: true }));
    case 'seenFinal':
      return withCard(state, event.entryId, (c) => ({ ...c, seenFinal: true }));
    case 'phase1Given':
      return withCard(state, event.entryId, (c) => ({
        ...c,
        phase1Given: true,
        spokenPhase2: [...new Set([...c.spokenPhase2, ...event.keys])],
      }));
    case 'phase2Spoken':
      return withCard(state, event.entryId, (c) => ({
        ...c,
        spokenPhase2: [...new Set([...c.spokenPhase2, ...event.keys])],
        phase2Announcements: c.phase2Announcements + 1,
      }));
    case 'homeBlurred':
      return state.card?.seenFinal ? { ...state, card: null } : state;
    case 'dismiss':
      return { ...state, card: null };
    case 'dismissEntry':
      return withCard(state, event.entryId, () => null);
    case 'reset':
      return { previousStatuses: event.baseline, card: null };
  }
}
