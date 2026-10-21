import { ROLE_LABELS, RoleKey } from '../../../design-tokens/colors';
import { JournalEntry, Insight } from '../../../data/model';
import { PipelineJob } from '../../../data/pipeline';
import { JournalFilter } from '../types';
import { SESSION_UNREADABLE_ERROR_TEXT } from '../../../services/sessionUnreadableEscape';
import { SUPABASE_UNREACHABLE_ERROR_TEXT } from '../../../services/supabaseReachability';
import type { GoodPartsIconName } from '../../iconGlyphs';

/** Maps raw store entries to the display shape. Returns [] when the store is empty — the UI renders a real empty state, never demo data. */
export function mapEntriesForDisplay(
  storeEntries: Array<{
    id: string;
    transcript?: string;
    status?: string;
    title?: string;
    partsCount?: number;
    parts?: Array<{ name: string; roleCategory: string }>;
    createdAt?: Date;
    updatedAt?: Date;
    analysis?: { mood?: { primary?: string }; themes?: string[]; summary?: string };
    analysisError?: string;
    source?: string;
    occurredAt?: Date;
  }>,
): JournalEntry[] {
  return storeEntries.map((e) => ({
    id: e.id,
    transcript: e.transcript || '',
    status: e.status || 'unknown',
    title: e.title,
    partsCount: e.partsCount || 0,
    parts: e.parts,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    analysis: e.analysis,
    analysisError: e.analysisError,
    // Provenance rides along so the card can tell an import from a take (GOO-784), and the
    // first-session prompt can count takes only (decision 017).
    ...(e.source ? { source: e.source } : {}),
    ...(e.occurredAt ? { occurredAt: e.occurredAt } : {}),
  }));
}

/** Filters entries by the active JournalFilter — 'all' or an IFS part role
 *  (GOO-310; pipeline-status filtering moved to the Activity view). */
export function filterEntries(entries: JournalEntry[], filter: JournalFilter): JournalEntry[] {
  if (filter === 'all') return entries;
  return entries.filter((entry) =>
    (entry.parts || []).some(
      (p: { roleCategory: string }) => p.roleCategory.toLowerCase() === filter,
    ),
  );
}

/**
 * The insight for the card that leads the home tab, or undefined when there are none — the UI
 * hides the card rather than showing demo data.
 *
 * UNREAD first, then priority. Sorting on priority alone meant the card showed the same
 * insight forever: the highest-priority one wins every render, so a user who read it saw
 * it again on every launch while newer insights piled up behind it unseen. Production had
 * 18 insights and the card was only ever able to surface one of them.
 *
 * Falls back to the highest-priority READ insight once everything has been seen, rather
 * than hiding the card. The card is a standing feature of the feed; making it vanish the
 * moment a user catches up would read as something breaking, not as an inbox emptying.
 */
export function pickInsight(storeInsights: Insight[]): Insight | undefined {
  if (storeInsights.length === 0) return undefined;
  const byPriority = [...storeInsights].sort((a, b) => b.priority - a.priority);
  return byPriority.find((i) => !i.isRead) ?? byPriority[0];
}

/** Section title for the day-header above History's entry list. Not "Recent" for the whole
 *  journal: that is home's strip of the newest entries. */
export function formatDayHeaderTitle(filter: JournalFilter): string {
  if (filter === 'all') return 'All';
  // GOO-437: labels only, no colors — so this selector stays theme-free.
  // hasOwn (not `?? filter`) so a prototype-member key can't leak a function.
  return Object.hasOwn(ROLE_LABELS, filter) ? ROLE_LABELS[filter as RoleKey] : filter;
}

/** What the feed says when it has no rows to show. */
export interface JournalEmptyPrompt {
  text: string;
  /** What tapping it does — or that it is not tappable at all. */
  action: 'record' | 'clear-filter' | 'retry' | 'none';
  /**
   * A second, separate control beside the prompt. Only 'start-fresh' exists: the confirmed
   * escape from a session this device can no longer decrypt (GOO-535).
   */
  secondary?: 'start-fresh';
}

/** Where the empty prompt shows. Home has the record controls and the top bar's panel that a
 *  pending take lives in; History, a screen pushed over the tabs, has neither. */
export type EmptyPromptSurface = 'home' | 'history';

/** The copy for the three states that point somewhere: at recording, or at the panel up top. */
const POINTING_COPY: Record<EmptyPromptSurface, { failed: string; active: string; empty: JournalEmptyPrompt }> = {
  home: {
    failed: 'Your first entry needs you. See the panel up top.',
    active: 'Your first entry is on its way. See the panel up top.',
    empty: { text: "Nothing here yet. Speak when you're ready.", action: 'record' },
  },
  // One step back is home, where both the panel and the record controls are.
  history: {
    failed: 'Your first entry needs you. Go back to the home tab to see it.',
    active: 'Your first entry is on its way.',
    empty: { text: 'Nothing here yet. Your entries will show up here.', action: 'none' },
  },
};

/** What journalEmptyPrompt reads: the feed's entry count, the pending takes, the store's load
 *  signals, and the screen it shows on. */
export interface JournalEmptyPromptInput {
  entryCount: number;
  pendingActiveCount: number;
  pendingFailedCount: number;
  isLoading: boolean;
  loadError: string | null;
  /** Set only when the bootstrap could not read the persisted session (GOO-535). */
  sessionUnreadable?: { offerFreshStart: boolean } | null;
  /**
   * Set when bootstraps in a row sent their requests and heard nothing back (GOO-1160): the
   * network in between, not GoodParts and not the device, is what is failing.
   */
  supabaseUnreachable?: boolean;
  /** Home when omitted. */
  surface?: EmptyPromptSurface;
}

/**
 * The empty-feed message.
 *
 * The pending-take case is the one that is easy to get wrong. A take that has not
 * finished has no feed row (it lives in the top bar's peek region), so on a
 * user's FIRST take the feed is genuinely empty while the entry is on its way.
 * Inviting them to "speak when you're ready" there reads as if the recording was
 * lost and prompts a duplicate; claiming a filter hid it is simply untrue, since
 * there is nothing to filter yet.
 *
 * It reads the two pending counts SEPARATELY rather than one total, because a
 * failed take and a running one need opposite messages: describing a failure as
 * "on its way" tells the user to wait for something that will never arrive, and
 * the panel it points at is asking them to choose Retry or Discard.
 *
 * It also reads the store's load signals (GOO-441): without them, a returning
 * user's cold start and a failed fetch both fell through to "Nothing here yet" —
 * the first-run invitation was doing duty as loading state, error state, and
 * empty state at once, so a network failure was indistinguishable from an
 * empty account.
 *
 * `surface` words the pointing states for the screen they show on (GOO-726): History must
 * not invite a recording it cannot start, or send the user to a panel it does not have.
 */
export function journalEmptyPrompt({
  entryCount,
  pendingActiveCount,
  pendingFailedCount,
  isLoading,
  loadError,
  sessionUnreadable = null,
  supabaseUnreachable = false,
  surface = 'home',
}: JournalEmptyPromptInput): JournalEmptyPrompt {
  if (entryCount > 0) {
    // Entries exist but none match the active filter — don't imply the journal is
    // empty; tapping clears the filter back to all. Still FIRST, above loading and
    // error: when entries exist the feed shows them, so this prompt only renders
    // because the FILTER emptied the list — and that is what it must say,
    // regardless of a reload in flight or a stale error.
    return { text: 'No entries match this filter.', action: 'clear-filter' };
  }
  if (isLoading) {
    // The cold start every returning user hits: their entries are in flight, not
    // absent, and this must NOT read as first-run (inviting a first recording from
    // someone with a full journal). Above the error case so a retry in flight
    // reads as progress, not as the failure it is recovering from.
    return { text: 'Gathering your journal…', action: 'none' };
  }
  if (loadError !== null && sessionUnreadable !== null) {
    // Not a network failure (GOO-535): the session on this device could not be decrypted, and
    // saying "couldn't reach" would send the user checking their connection. Retry stays the
    // tap, since a Keystore blip does recover; the fresh start is offered beside it only once
    // enough launches have failed the same way, and never replaces it.
    return sessionUnreadable.offerFreshStart
      ? { text: SESSION_UNREADABLE_ERROR_TEXT, action: 'retry', secondary: 'start-fresh' }
      : { text: SESSION_UNREADABLE_ERROR_TEXT, action: 'retry' };
  }
  if (loadError !== null && supabaseUnreachable) {
    // Requests went out and nothing came back, twice in a row (GOO-1160). Retrying the same way
    // keeps failing, so the plain "tap to try again" would read as a promise; this says where the
    // problem is without blaming the user or claiming an outage. The tap stays: networks change.
    return { text: SUPABASE_UNREACHABLE_ERROR_TEXT, action: 'retry' };
  }
  if (loadError !== null) {
    // The fetch failed and nothing is retrying. Warm, non-clinical, and visibly
    // different from empty — a network failure must not masquerade as an empty
    // account — with a tap-to-retry so recovery doesn't require an app restart.
    return { text: "Couldn't reach your journal. Tap to try again.", action: 'retry' };
  }
  const copy = POINTING_COPY[surface];
  if (pendingFailedCount > 0) {
    // Ranked above the running case for the same reason the peek ranks it there:
    // only this one is stuck, and only this one is asking for a decision.
    return { text: copy.failed, action: 'none' };
  }
  if (pendingActiveCount > 0) {
    // Deliberately not "transcribing": an offline take is saved and waiting for a
    // connection, not running. "On its way" is true of both.
    return { text: copy.active, action: 'none' };
  }
  return { ...copy.empty };
}

/**
 * The glyph beside the empty prompt's text (GOO-726). The mic is the record control's glyph, so
 * the prompt wears it only when tapping it starts a take: its action is record and the caller
 * `canRecord` right now (home, with the microphone granted and no take in flight). Anywhere else
 * (History, a pending first take, no mic access, a live take) a mic in the prompt's frame would
 * look like a control that is not there, so it wears the journal's book. A retry wears refresh.
 */
export function emptyPromptIcon(action: JournalEmptyPrompt['action'], canRecord: boolean): GoodPartsIconName {
  if (action === 'retry') return 'refresh';
  return action === 'record' && canRecord ? 'mic' : 'book';
}

export interface PartitionedJobs {
  inFlight: PipelineJob[];
  failedCount: number;
  activityCount: number;
}

/** Splits a flat job list into in-flight, failed counts, and total activity count. */
export function partitionJobs(jobs: readonly PipelineJob[]): PartitionedJobs {
  const inFlight: PipelineJob[] = [];
  let failedCount = 0;
  for (const j of jobs) {
    if (j.state === 'running' || j.state === 'queued' || j.state === 'paused') inFlight.push(j);
    else if (j.state === 'failed') failedCount += 1;
  }
  return { inFlight, failedCount, activityCount: inFlight.length + failedCount };
}
