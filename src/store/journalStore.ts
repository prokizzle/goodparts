import { create } from 'zustand';
import { AppState } from 'react-native';
import type { ReflectSubjectRef } from '../data/reflectSubject';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from '../services/sentry';
import { collection, query, orderBy, limit, getDocs, getDoc, addDoc, Timestamp, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db, ensureAuthenticated } from '../firebase/config';
import { USE_SUPABASE, ensureSupabaseAuth, startFreshSession, supabase } from '../supabase/config';
import { SessionUnreadableError } from '../services/sessionUnreadableEscape';
import { redeemPendingMergeClaim } from '../supabase/auth';
import * as sb from '../supabase/journal';
import { getOnboardingProfile, saveOnboardingProfile } from '../services/onboardingProfile';
import { shouldSeedPrompts } from './onboardingSeedGate';
import { isExpectedGateRejection } from '../data/trial';
import { isSessionMismatch } from '../supabase/expectedCaller';
import { toError } from '../utils/errors';
import { STATUS_BASELINE_FRACTION } from '../data/pipelineUtils';
import type { Insight, InsightEvidenceEntry, InsightPartReference, JournalEntry } from '../data/model';
import { dateFromTimestamp, sortByCreatedAtDesc } from './dateHelpers';
import { nextCursor, appendPage, computeHasMore } from './entriesPagination';
import {
  add as addPending,
  fail as failPending,
  markOffline as markOfflinePending,
  resolve as resolvePending,
  type PendingTranscription,
} from './pendingTranscriptions';
import { pendingTranscriptionsAfterSessionChange } from './pendingTranscriptionSession';
import {
  captureSession,
  type SessionIdentity,
  type SessionScope,
} from './sessionScope';
import { authSessionTransition } from './authSessionSync';
import { isStaleBootstrapAfterAuthRead } from './bootstrapSessionCheck';
import { createLoadSequencer } from './loadSequence';
import { createMergeClaimRetry } from '../services/mergeClaimRetry';
import {
  handsOverBeforeLoad,
  type ObservableClaimFailure,
  type PendingClaimOutcome,
} from '../services/mergeClaimOutcome';
import { mergeClaimFailureWarning, type AnonymousDataWarning } from '../services/anonymousDataGuard';
/** Shared so both submit paths reject with the identical, user-facing wording. */
const SUBMIT_TIMEOUT_MESSAGE = 'Saving timed out. Please try again.';

/**
 * Bound on the caller's post-submit hook. Short on purpose: by the time it runs the
 * entry is already committed, so this is bookkeeping, and a hung hook must never turn
 * a successful save into a rejection the worker would retry.
 */
const SUBMIT_HOOK_TIMEOUT_MS = 5_000;

/**
 * Insights marked read locally this session, whose server write may not have landed yet.
 *
 * `loadAll` replaces the whole insights array, so an optimistic `isRead` can be clobbered
 * by a reload whose fetch started before the write committed — the card would then show
 * the insight the user just opened, again. This is the set that survives that.
 *
 * Safe to keep for the whole session with no expiry because `isRead` is MONOTONIC: an
 * insight that has been read never becomes unread, so re-applying the flag can only ever
 * agree with the server. That is what makes this a one-line merge rather than a
 * reconciliation with timestamps.
 *
 * Module-level rather than store state: it must not trigger renders of its own, and it is
 * read inside the loadAll mapping rather than by any component. Cleared on reset() so a
 * different account never inherits it.
 */
const locallyReadInsightIds = new Set<string>();

/**
 * Orders overlapping `loadAll` calls: a load writes only if no load that started after it already
 * has, so a refresh that started before a merge committed cannot take the reclaimed journal back
 * off the screen (GOO-523). Module-level for the same reason as the set above: it must not
 * trigger renders, and only loadAll reads it.
 */
const loads = createLoadSequencer();

/**
 * Counts loadMoreEntries requests, so a page that is dropped clears the footer spinner only while
 * no newer page request owns it (GOO-523).
 */
let loadMoreGeneration = 0;

export interface EntrySubmitOptions {
  /**
   * Idempotency key forwarded to submit_entry as `p_client_key`. Derived from the
   * persisted transcription job (`${jobId}-${createdAt}`), so a Retry of the same take
   * re-sends the identical value and the server resolves it to the entry it already
   * admitted instead of creating a second one.
   *
   * Omitted for callers with no durable job to key on. The server treats a missing or
   * blank key as absent and behaves exactly as it did before the key existed, so this
   * is safe to leave unset — it just forfeits the protection.
   */
  clientKey?: string;
  /** Called immediately after the irreversible submit RPC succeeds, before reload. */
  onEntrySubmitted?: (entryId: string) => void | Promise<void>;
  /**
   * What this entry was a reflection on — stored as entries.subject_kind/subject_id
   * (GOO-375). Captured at record START and carried on the transcription job, so it
   * arrives here from the job rather than from a live read at save time.
   *
   * Supabase only. The Firebase fallback has no equivalent field and deliberately
   * drops it rather than inventing a shadow schema on a path being retired — a
   * reflection saved there records the entry, just not what prompted it.
   */
  subject?: ReflectSubjectRef | null;
  /**
   * The account the entry belongs to, sent to the server so it refuses the submit if the
   * request arrives under a different session (GOO-557). A transcription job supplies the uid
   * it was stamped with when recorded; that is the one that must be named, because the drain
   * can reach this save after an account switch, when the live uid is already someone else's.
   * Omitted, the action names the uid it started under.
   */
  expectedUid?: string | null;
}

// Re-export the pending-transcription type through the store so consumers can
// pull it from one place (the pure reducer stays store-decoupled; the store is
// the public surface). See src/store/pendingTranscriptions.ts for the reducer.
export type { PendingTranscription } from './pendingTranscriptions';

export interface PipelineStatusRecord {
  status: string;
  fraction: number | null;
  errorMessage?: string;
  finishedAt?: number;
  /** Last non-terminal stage key seen; used so failed jobs render the stage they failed at. */
  lastStageKey?: string;
}

export interface FSInsight {
  id: string; type: string; title: string; body: string;
  detailBody?: string;
  /** GOO-438: optional, and NO hex fallback here — the store used to coerce a
   *  missing accentColor to the light accent '#c4956a', which pre-empted the
   *  themed accent/accentText fallback at every render site (the ink would
   *  have stayed 2.67:1 on light and light-frozen in dark). Absent means
   *  "let the theme decide". */
  icon: string; accentColor?: string; priority: number;
  isRead: boolean; createdAt?: Date;
  /** Entries the model cited for this insight. Always [] on the Firestore path. */
  evidence: InsightEvidenceEntry[];
  parts: InsightPartReference[];
}

export interface FSPart {
  id: string; name: string; canonicalName: string;
  roleCategory: string; description?: string; summary?: string; frequency?: number;
  firstSeen?: Date; lastSeen?: Date;
  color?: string;
}

export interface FSMention {
  id: string; name: string; canonicalName: string;
  type: 'person' | 'pet' | 'place' | 'situation' | 'scenario';
  relationship?: string; valence?: number;
  frequency?: number; associatedPartIds?: string[];
  firstMentioned?: Date; lastMentioned?: Date; summary?: string;
}

interface FSEntry {
  id: string; transcript: string;
  status: string; title?: string; partsCount?: number;
  parts?: Array<{ name: string; roleCategory: string }>;
  analysis?: { mood?: { primary?: string }; themes?: string[]; summary?: string };
  createdAt?: Date;
  /** Raw DB created_at string — the pagination cursor (see nextCursor). */
  createdAtIso?: string;
  updatedAt?: Date;
  analysisError?: string;
}

interface JournalState {
  uid: string | null; isAuthenticated: boolean; isLoading: boolean;
  /** Advanced on every session transition; see SessionIdentity. */
  sessionEpoch: number;
  /**
   * Advanced when rows may have moved into the current account without a session transition:
   * after every bootstrap, which follows a sign-in's merge, and when a deferred merge retry's
   * reload lands. Detail screens key their own fetches on it; see hooks/useResetOnAccountChange.
   */
  accountDataGeneration: number;
  /**
   * Count of loads that have APPLIED data to the store — not a spinner and not a load count.
   * `isLoading` cannot stand in for it: every in-scope settle clears the spinner, including a
   * load a newer one has already overtaken (loadSequence.ts), so `!isLoading` can be true while
   * the load that will actually populate the store is still in flight. Anything that must not
   * read an empty store waits for this to advance instead (see store/onboardingSeedTrigger).
   */
  loadsApplied: number;
  entries: FSEntry[]; parts: FSPart[]; mentions: FSMention[]; insights: FSInsight[];
  pipelineStatuses: Record<string, PipelineStatusRecord>;
  pipelineErrors: Record<string, string>;
  error: string | null;
  /**
   * Set when the last bootstrap failed because the persisted session could not be read (GOO-535),
   * with whether enough launches have failed that way to offer starting fresh. Null otherwise.
   */
  sessionUnreadable: { offerFreshStart: boolean } | null;
  /** Feed pagination: whether another page likely exists, whether a page is in
   *  flight, and the last page-load error (entries stay visible on error). */
  hasMoreEntries: boolean;
  isLoadingMore: boolean;
  entriesPageError: string | null;
  entryIds: string[];
  /** Free-trial entries used (server counter); gates recording before the paywall. */
  trialEntriesUsed: number;
  /** Server-side subscription status (RevenueCat-truth fallback when isPro lags). */
  subscriptionStatus: string | null;
  /** Server-generated typed prompts, ranked — the client shows the top one. */
  serverPrompts: sb.ServerPrompt[];
  /**
   * Optimistic cards for takes still transcribing (or that failed) in the
   * background queue. Keyed by the job's `jobId`, ordered/deduped for the feed by
   * `buildJournalFeed`. NOT persisted — rebuilt from the durable transcription
   * queue via the `onPending` replay on launch (see recording.ts startup sweep).
   */
  pendingTranscriptions: PendingTranscription[];
  /**
   * One-shot notice for a deferred merge claim that came back spent, published by the merge retry
   * once nothing it is still doing could contradict it (services/mergeClaimRetry.ts).
   */
  pendingMergeFailureNotice: (AnonymousDataWarning & { reason: ObservableClaimFailure }) | null;

  initialize: () => Promise<void>;
  /**
   * The user's confirmed "start fresh on this device" (GOO-535): discard the unreadable session,
   * then bootstrap and load as usual. A failure leaves the empty state and its retry in place.
   */
  startFresh: () => Promise<void>;
  /** Clear all in-memory user data + auth back to the empty initial state (used on
   *  account deletion so a re-init failure can't leave the deleted user's data on
   *  screen). */
  reset: () => void;
  maybeSeedOnboardingPrompts: () => Promise<void>;
  addEntry: (
    transcript: string,
    duration?: number,
    promptId?: string | null,
    hooks?: EntrySubmitOptions,
  ) => Promise<string>;
  /**
   * Admit an audio-first entry from an already-uploaded WAV (long cloud takes
   * routed through the async transcription path — see `recording.ts`'s
   * `drainTranscriptions`). Mirrors `addEntry`'s submit+reload shape, but by
   * Storage path instead of transcript text: the server transcribes async via
   * AssemblyAI and reports progress through the entry's own Realtime pipeline.
   */
  submitAudioEntry: (
    storagePath: string,
    audioDuration?: number,
    promptId?: string | null,
    hooks?: EntrySubmitOptions,
  ) => Promise<string>;
  /** Drop every optimistic pending card (session rotation — queue replay re-adds). */
  clearPendingTranscriptions: () => void;
  /** Upsert a pending card by `jobId` (append new, or replace in place for Retry). */
  addPendingTranscription: (pending: PendingTranscription) => void;
  /** Flip the card matching `jobId` to `status: 'failed'` with the given error. */
  failPendingTranscription: (jobId: string, error: string) => void;
  /** Flip a pending card to 'offline' — a cloud take waiting for connectivity. */
  markOfflineTranscription: (jobId: string) => void;
  /** Drop the card matching `jobId` — the success handoff AND the Discard drop. */
  resolvePendingTranscription: (jobId: string) => void;
  loadAll: () => Promise<void>;
  /**
   * Retries a deferred merge claim now, reloading if rows moved, with follow-ups while it stays
   * unsettled; see services/mergeClaimRetry.ts. For the root layout's triggers: a return to the
   * foreground and a reconnect. Never rejects.
   */
  retryPendingMerge: () => Promise<void>;
  dismissPendingMergeFailureNotice: () => void;
  /** Clear every slice that belongs to one account, keeping session identity itself. */
  clearAccountScopedState: () => void;
  /** The current session identity, for session-scoped writes (see sessionScope.ts). */
  sessionIdentity: () => SessionIdentity;
  /** Advances accountDataGeneration, so mounted detail screens refetch what they hold. */
  markAccountDataChanged: () => void;
  /** Apply a Supabase auth state change to the store's session identity (GOO-556). */
  syncAuthSession: (sessionUserId: string | null, event: string) => void;
  /** Subscribe the store to Supabase auth state changes; returns the unsubscribe. */
  watchAuthSession: () => () => void;
  /** Fetch the next page for the feed's infinite scroll (Supabase path). */
  loadMoreEntries: () => Promise<void>;
  watchPipeline: (entryId: string) => () => void;
  /** Keep serverPrompts live: subscribe to prompt changes and reload on any
   *  (catches the post-enrichment suggest-prompts write). Returns unsubscribe. */
  subscribeServerPrompts: () => () => void;
  retryEntry: (entryId: string) => Promise<void>;
  /** Rename a part; returns collision info so the caller can offer a merge. */
  renamePart: (partId: string, name: string) => Promise<sb.RenamePartResult>;
  /** Fetch on-demand AI name ideas for a part (GOO-315). */
  suggestPartNames: (partId: string, limit?: number) => Promise<sb.PartNameSuggestions>;
  deletePart: (partId: string) => Promise<void>;
  /** Fold `secondaryId` into `primaryId` (survivor); optional merged name. */
  mergeParts: (primaryId: string, secondaryId: string, name?: string | null) => Promise<void>;
  /** Rename a mention. On a canonical collision the server does NOT mutate and reports
   *  the colliding mention, so the caller can offer a merge instead of a failed rename. */
  renamePerson: (personId: string, name: string) => Promise<sb.RenamePersonResult>;
  /** GOO-457: set (user-owned) or clear (back to model control) a relationship. */
  updatePersonRelationship: (personId: string, relationship: string | null) => Promise<void>;
  /** Fold `secondaryId` person into `primaryId` (survivor); reloads (GOO-330). */
  mergePersons: (primaryId: string, secondaryId: string) => Promise<void>;
  /** The most recent undoable merge whose survivor is `primaryId`, or null (GOO-312). */
  getUndoableMerge: (primaryId: string) => Promise<sb.UndoableMerge | null>;
  /** Reverse a merge, restoring both parts; reloads on success (GOO-312). */
  undoMerge: (mergeId: string) => Promise<void>;
  /** Retire a server prompt (e.g. a duplicate suggestion): answered or dismissed. */
  resolvePrompt: (promptId: string, status: 'answered' | 'dismissed') => Promise<void>;
  /** Drop a prompt from serverPrompts locally only (no server call) — used when a
   *  recording answers it so the card advances to a fresh prompt immediately; the
   *  server marks it answered via submit_entry (GOO-318). */
  retireServerPrompt: (promptId: string) => void;
  /**
   * Mark an insight read, locally and on the server (GOO-365 follow-up).
   *
   * Optimistic and best-effort in that order. The local flag is what makes the journal's
   * brief card advance to the next unread insight on the very next render — waiting for
   * the round trip would leave the card showing the thing the user just opened. A failed
   * write is swallowed: nothing user-visible depends on the server copy until the next
   * load, and surfacing an error for "we did not record that you read this" would be
   * noise about something the user did not ask for.
   */
  markInsightRead: (insightId: string) => void;
  /**
   * Direct fetch for a detail route whose id is not in the cached top 20. Resolves null for an
   * insight that is not there (or a session that moved), and rejects on a failed load for the
   * current session, like the other detail loaders (see rethrowUnlessStale).
   */
  loadInsight: (insightId: string) => Promise<FSInsight | null>;
  partById: (id: string) => FSPart | undefined;
  loadEntryParts: (
    entryId: string,
  ) => Promise<
    Array<{ partId: string; name: string; roleCategory: string; quote: string | null; sentiment: number | null }>
  >;
  loadEntryPersons: (
    entryId: string,
  ) => Promise<Array<{ personId: string | null; name: string; context: string | null }>>;
  // `stance` (GOO-377) is how the user was relating to the part in that entry, carried
  // through raw — see partStanceLabel.ts, which is the only place it is interpreted.
  loadPartAppearances: (
    partId: string,
    limit?: number,
  ) => Promise<
    Array<{
      entryId: string;
      quote: string | null;
      sentiment: number | null;
      stance: string | null;
      createdAt: string | null;
    }>
  >;
  loadPart: (partId: string) => Promise<FSPart | null>;
  loadMentionAppearances: (
    personId: string,
    limit?: number,
  ) => Promise<Array<{ entryId: string; context: string | null; createdAt: string | null }>>;
  loadMention: (personId: string) => Promise<FSMention | null>;
  /** Parts co-occurring with a person across their entries (GOO-307). */
  loadRelatedParts: (personId: string) => Promise<sb.RelatedPart[]>;
}

// The entry save runs on the decoupled background-transcription worker, which has
// no timeout of its own (removing that avoids turning a slow post-submit reload
// into a false failure + duplicate). So bound the two legs HERE: the irreversible
// SUBMIT is bounded so a hung network can't wedge the single-flight worker; the
// post-submit REFRESH is bounded AND swallowed so a slow reload never fails an
// already-succeeded save. Generous on submit so a genuinely slow (not hung)
// network isn't turned into a spurious retry/duplicate.
const SUBMIT_TIMEOUT_MS = 45_000;
const RELOAD_TIMEOUT_MS = 30_000;
function withStoreTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); },
    );
  });
}

// Feed page size for the initial load and each infinite-scroll page.
const PAGE_SIZE = 20;
// Cap how many entries a full reload re-fetches, so a deeply-scrolled feed
// doesn't refetch hundreds/thousands on every loadAll (save / pipeline-complete).
const MAX_RELOAD = 200;

// JournalEntry (from the loaders) → the store's FSEntry shape. Shared by the
// initial load and loadMoreEntries so the mapping stays in one place.
function toFSEntry(x: JournalEntry): FSEntry {
  return {
    id: x.id, transcript: x.transcript, status: x.status, title: x.title,
    partsCount: x.partsCount, parts: x.parts,
    analysis: x.analysis, createdAt: x.createdAt, createdAtIso: x.createdAtIso,
    updatedAt: x.updatedAt, analysisError: x.analysisError,
  };
}

function toFSInsight(x: Insight): FSInsight {
  return {
    id: x.id,
    type: x.type,
    title: x.title,
    body: x.body,
    detailBody: x.detailBody,
    icon: x.icon ?? '',
    // GOO-438: pass through as-is — absent stays absent so render sites can
    // fall back to the themed accent/accentText pair.
    accentColor: x.accentColor,
    priority: x.priority,
    isRead: x.isRead || locallyReadInsightIds.has(x.id),
    createdAt: x.createdAt,
    evidence: x.evidence,
    parts: x.parts,
  };
}

/**
 * The catch arm of the detail-screen loaders (insight, entry parts/persons, part and mention
 * appearances, related parts, part, mention). They rethrow instead of resolving `[]`/`null`
 * because the screens tell a failed load (inline error + Retry) from an empty one ("not
 * found", "none yet"): swallowing the error rendered every outage as missing data. A session
 * that moved while the request was in flight still resolves empty, failure or not — that
 * answer belongs to an account that is gone, so there is nothing to retry (GOO-556).
 */
function rethrowUnlessStale<T>(error: unknown, session: SessionScope, empty: T): T {
  if (!session.isCurrent()) return empty;
  throw error;
}

/**
 * Publishes the spent-claim notice for the root presenter. Only the merge retry calls this, and it
 * decides when (GOO-524): the store keeps no rule of its own about it.
 */
function publishPendingMergeFailureNotice(reason: ObservableClaimFailure): void {
  const warning = mergeClaimFailureWarning(reason);
  useJournalStore.setState({
    pendingMergeFailureNotice: { reason, title: warning.title, message: warning.message },
  });
}

/** What the empty state needs to know about a bootstrap failure that was an unreadable session. */
function sessionUnreadableFrom(error: unknown): JournalState['sessionUnreadable'] {
  return error instanceof SessionUnreadableError ? { offerFreshStart: error.offerFreshStart } : null;
}

export const useJournalStore = create<JournalState>((set, get) => ({
  uid: null, isAuthenticated: false, isLoading: true,
  loadsApplied: 0,
  sessionEpoch: 0,
  accountDataGeneration: 0,
  entries: [], parts: [], mentions: [], insights: [],
  pipelineStatuses: {}, pipelineErrors: {}, entryIds: [],
  hasMoreEntries: false, isLoadingMore: false, entriesPageError: null,
  trialEntriesUsed: 0,
  subscriptionStatus: null,
  serverPrompts: [],
  pendingTranscriptions: [],
  pendingMergeFailureNotice: null,
  error: null,
  sessionUnreadable: null,

  // Everything in the store that belongs to ONE account. `reset()` clears it at sign-out and
  // `initialize()` clears it when it finds a different uid than the store held — the two must
  // agree on what "account-scoped" means, so they share one definition rather than two lists
  // that drift (GOO-556).
  clearAccountScopedState: () => {
    locallyReadInsightIds.clear();
    set({
      entries: [],
      parts: [],
      mentions: [],
      insights: [],
      pipelineStatuses: {},
      pipelineErrors: {},
      entryIds: [],
      hasMoreEntries: false,
      isLoadingMore: false,
      entriesPageError: null,
      trialEntriesUsed: 0,
      subscriptionStatus: null,
      serverPrompts: [],
      pendingTranscriptions: pendingTranscriptionsAfterSessionChange(get().pendingTranscriptions),
      pendingMergeFailureNotice: null,
      error: null,
      // The mark is per account, not per store lifetime: a count carried over from the
      // previous account would say "a load has landed" while the new account's entries are
      // still empty, which is exactly the empty-store read it exists to prevent (GOO-556).
      loadsApplied: 0,
    });
  },

  sessionIdentity: () => ({ uid: get().uid, epoch: get().sessionEpoch }),

  markAccountDataChanged: () => set({ accountDataGeneration: get().accountDataGeneration + 1 }),

  syncAuthSession: (sessionUserId, event) => {
    const transition = authSessionTransition(get().uid, sessionUserId, event);
    if (transition.kind === 'none') return;
    // Every transition advances the epoch, so a scope captured before it can never read as
    // current again — including after A -> B -> A, where the uid alone would match.
    const sessionEpoch = get().sessionEpoch + 1;
    if (transition.kind === 'signed-out') {
      get().clearAccountScopedState();
      set({ uid: null, isAuthenticated: false, isLoading: false, sessionEpoch });
      return;
    }
    if (transition.clear) get().clearAccountScopedState();
    // `isLoading: false` because any load still running belongs to the previous account: its
    // scope no longer matches, so its own `isLoading: false` will be dropped and nothing else
    // would clear the spinner. A load for the new account cannot have started yet — it needs
    // this uid to start.
    set({
      uid: transition.uid,
      isAuthenticated: true,
      sessionEpoch,
      ...(transition.clear ? { isLoading: false } : {}),
    });
  },

  watchAuthSession: () => {
    if (!USE_SUPABASE) return () => {};
    // The callback must stay synchronous and must not call back into supabase: auth-js awaits
    // subscribers while it holds its session lock, so an awaited supabase call from here would
    // deadlock the very sign-in that fired it. It only moves store state.
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      get().syncAuthSession(session?.user?.id ?? null, event);
    });
    return () => data.subscription.unsubscribe();
  },

  reset: () => {
    // Deliberately does NOT touch the durable transcription queue. Ownership is enforced
    // structurally instead: each job carries the uid that recorded it and the worker
    // refuses to drain a job for a different session (transcriptionQueue.isDrainableBy).
    // Purging here would give a synchronous store method an un-awaitable, irreversible
    // filesystem side effect, and would destroy takes the app is explicitly holding for
    // Retry — before the sign-out that justified destroying them is known to have
    // succeeded.
    //
    // The optimistic-read set IS cleared: it is per-account, and uuids make a collision
    // impossible, but inheriting another user's read state is not a thing to leave to
    // chance on a shared device.
    get().clearAccountScopedState();
    set({
      uid: null,
      isAuthenticated: false,
      sessionEpoch: get().sessionEpoch + 1,
      // Cleared here because a load in flight at sign-out no longer clears it: that load's
      // writes are now dropped by its session scope (GOO-556), including the `isLoading:
      // false` it used to carry, which would otherwise strand the spinner until the next
      // sign-in.
      isLoading: false,
    });
  },

  initialize: async () => {
    addAppBreadcrumb('auth', 'Journal store bootstrap started');
    try {
      // No pre-clear needed on the Supabase path: `syncAuthSession` already adopted and cleared
      // at the swap, before the sign-in call that switched accounts returned — so by the time
      // this runs, a failed auth read below leaves the NEW account's empty store, never the
      // previous account's rows.
      set({ isLoading: true, error: null, sessionUnreadable: null });
      const epochBeforeAuth = get().sessionEpoch;
      const uidBeforeAuth = get().uid;
      const uid = USE_SUPABASE ? await ensureSupabaseAuth() : await ensureAuthenticated();
      if (USE_SUPABASE) {
        // The auth subscription is the authority on which account the store holds, and it is
        // newer than this read whenever the two disagree. If any session transition landed
        // while this bootstrap was reading auth, the uid it read may belong to a session that
        // is already gone — writing it would reinstate that account over the live session,
        // and its loadAll would capture that uid as current (GOO-556).
        //
        // Judged by the epoch rather than by comparing uids. A uid comparison missed the launch
        // case: this bootstrap starts with a null uid, so "persisted session A read, then signed
        // out before the read returned" left the store null again and looked like no change.
        //
        // Exactly one transition is expected and not stale: the first anonymous sign-in inside
        // ensureSupabaseAuth() itself, which moves the store from no account to the uid this
        // call returns in a single step. Anything else is stale — including A -> B -> A, where
        // the final uid matches the one this read returned but an intermediate switch happened,
        // so the bootstrap must not go on to redeem a merge claim or load for it.
        if (
          isStaleBootstrapAfterAuthRead({
            epochBeforeAuth,
            uidBeforeAuth,
            epochAfterAuth: get().sessionEpoch,
            storeUidAfterAuth: get().uid,
            authReadUid: uid,
          })
        ) {
          // Abandon this bootstrap, but do not leave the store unbootstrapped. Most transitions
          // come from a flow that re-bootstraps for itself (sign-in, sign-out), but not all: a
          // sign-out auth-js performs on its own at launch, after a failed token refresh, has
          // no caller waiting to reload. Starting over reads the session that is live now.
          addAppBreadcrumb('auth', 'Stale bootstrap restarted after a session change');
          void get().initialize();
          return;
        }
      } else if (get().uid !== null && get().uid !== uid) {
        // The Firestore path has no auth subscription, so a different uid is cleared, and the
        // transition recorded, here.
        get().clearAccountScopedState();
        set({ sessionEpoch: get().sessionEpoch + 1 });
      }
      set({ uid, isAuthenticated: true });
      addAppBreadcrumb('auth', USE_SUPABASE ? 'Supabase auth ready' : 'Firebase auth ready');
      // Finish a merge that did not complete at sign-in — a crash, a kill or a
      // dropped connection between switching sessions and redeeming leaves the claim
      // waiting. BEFORE loadAll, so a successful retry means this bootstrap already
      // shows the reclaimed journal instead of an empty one until the next launch.
      // Never throws; a failure just means the entries are still pending.
      // Scoped like everything else this bootstrap does after adopting the uid. The redemption
      // awaits a secure-storage read before its RPC, and a switch landing there would redeem
      // this device's pending claim into whichever account signed in meanwhile (GOO-556).
      //
      // A 'busy' result means another claim actor holds auth.ts's claim gate, and this bootstrap
      // does not wait for it, because the holder owns the reload: the sign-in screen re-bootstraps
      // once nativeSignIn returns, and the foreground retry reloads while the store is on the
      // account the rows moved into (GOO-523).
      const bootstrapSession = captureSession(() => get().sessionIdentity());
      let claim: PendingClaimOutcome | null = null;
      if (USE_SUPABASE) {
        claim = await redeemPendingMergeClaim(bootstrapSession.isCurrent, uid, 'bootstrap');
        if (claim.kind === 'merged') {
          addAppBreadcrumb('auth', 'Pending account merge completed');
        } else if (claim.kind === 'busy') {
          addAppBreadcrumb('auth', 'Pending account merge left to the claim gate holder');
        }
      }
      // Re-checked after redemption, and restarted rather than abandoned. If the session moved
      // during the claim read, falling through would reach loadAll() with whatever uid is live —
      // null after an autonomous sign-out, where loadAll returns immediately — and no caller
      // would ever bootstrap the new session (GOO-556).
      if (!bootstrapSession.isCurrent()) {
        addAppBreadcrumb('auth', 'Bootstrap restarted after a session change during claim redemption');
        void get().initialize();
        return;
      }
      // Registered before the load as well as after it, for an outcome that cannot wait for the load
      // (handsOverBeforeLoad). loadAll has no deadline, so if it never settles the hand-over below
      // never runs. A claim this bootstrap already consumed would leave its rows hidden with nothing
      // left to retry: the follow-up this schedules reloads under a deadline, and the load sequencer
      // keeps the two loads from overwriting each other; the hand-over after the load settles or
      // keeps the debt (GOO-523). A spent claim's notice is not lost with such a load either:
      // not_anonymous shows from this hand-over, and claim_not_found is owed with the debt (GOO-524).
      if (claim && handsOverBeforeLoad(claim)) mergeClaimRetry.scheduleAfter(claim, uid, false);
      await get().loadAll();
      // And after the load. If the session moved while it was in flight, loadAll dropped its
      // writes without setting `error`, so the seed gate below would read an empty store as a
      // brand-new user and seed the new session while its journal was never loaded (GOO-556).
      if (!bootstrapSession.isCurrent()) {
        addAppBreadcrumb('auth', 'Bootstrap restarted after a session change during load');
        void get().initialize();
        return;
      }
      // Rows can arrive in this account under the same uid: the sign-in before this bootstrap
      // redeemed its merge claim after swapping sessions, or this bootstrap redeemed a deferred
      // one. Detail screens that refetched at the swap hold answers from before the rows moved.
      get().markAccountDataChanged();
      addAppBreadcrumb('journal', 'Journal data loaded');
      // A claim this bootstrap could not settle gets follow-ups, and so do rows it moved that the
      // load above did not put on screen. This bootstrap is often the one straight after a deferred
      // sign-in, and a user who then stays in the app produces no return to the foreground or
      // reconnect to retry either before the claim expires. Handed over after the load, so the
      // retry knows whether the journal landed (GOO-523).
      //
      // The retry also decides a spent claim's notice from the hand-overs: not_anonymous from the
      // first one, and claim_not_found once a load for this account lands, this one or a later
      // follow-up's. It recognises the same outcome handed over before the load, so the notice shows
      // once (GOO-524).
      if (claim) mergeClaimRetry.scheduleAfter(claim, uid, !get().error);
      // Fire-and-forget after data loads (entry count is known): a brand-new user
      // gets backend-personalized prompts. Best-effort — must not block or fail
      // bootstrap; client-templated prompts already cover the gap. Gate on a
      // SUCCESSFUL load: loadAll swallows its errors (sets `error`, leaves
      // `entries` empty), so seeding off a failed load would read a stale empty
      // entries array and spuriously seed a returning user.
      if (!get().error) void get().maybeSeedOnboardingPrompts();
    } catch (e) {
      addAppBreadcrumb('auth', 'Journal store bootstrap failed', undefined, 'warning');
      Sentry.captureException(toError(e), {
        tags: {
          module: 'journal',
          phase: 'bootstrap',
          operation: 'initialize',
          flow: 'initialize',
        },
      });
      set({ error: String(e), isLoading: false, sessionUnreadable: sessionUnreadableFrom(e) });
    }
  },

  startFresh: async () => {
    addAppBreadcrumb('auth', 'User chose to start fresh on this device');
    set({ isLoading: true, error: null, sessionUnreadable: null });
    try {
      await startFreshSession();
    } catch (e) {
      Sentry.captureException(toError(e), {
        tags: { module: 'journal', phase: 'bootstrap', operation: 'startFresh', flow: 'sessionUnreadable' },
      });
      set({ error: String(e), isLoading: false, sessionUnreadable: sessionUnreadableFrom(e) });
      return;
    }
    await get().initialize();
  },

  maybeSeedOnboardingPrompts: async () => {
    // One-shot backend prompt seed for a brand-new user. The gate (pure, tested)
    // enforces: Supabase path, not already seeded, no entries yet, and a captured
    // onboarding hint. Stamp seededAt only after the RPC succeeds so a failure
    // retries next launch; the RPC is itself idempotent server-side.
    //
    // Cheap short-circuit BEFORE the AsyncStorage read: this runs on every
    // bootstrap, but only the Supabase path with a brand-new (entry-less) user can
    // ever seed, so skip the disk read on the Firebase path / for returning users.
    if (!USE_SUPABASE || get().entries.length > 0) return;
    // Scoped even though it writes no store state: `seed_prompts` is account-scoped on the
    // server, and the AsyncStorage read below is an await a switch can land inside. Seeding
    // one account's onboarding answers into another's prompts — and stamping the shared
    // profile seeded, so it never retries — is the one failure here that is not best-effort
    // (GOO-556).
    const session = captureSession(() => get().sessionIdentity());
    try {
      const stored = await getOnboardingProfile();
      if (!session.isCurrent()) return;
      // A profile with no account is claimed by the first account that seeds from it. Onboarding
      // can finish before the first anonymous session exists (offline first launch, or a fast
      // tap-through that beats the bootstrap), which writes `capturedForUid: null`; left null it
      // would stay a wildcard any later account could seed from. Onboarding happens before any
      // sign-in is possible, so the first account to bootstrap afterwards is the one that gave
      // the answers.
      const profile = stored.capturedForUid === null ? { ...stored, capturedForUid: session.uid } : stored;
      if (!shouldSeedPrompts({ useSupabase: USE_SUPABASE, entryCount: get().entries.length, profile, uid: get().uid })) return;
      if (stored.capturedForUid === null) {
        await saveOnboardingProfile(profile);
        // That write is an await too. Without this check a switch landing inside it would
        // carry the previous account's answers straight into the new account's RPC below.
        if (!session.isCurrent()) return;
      }
      await sb.seedPrompts(profile.firstPart, profile.focus, session.uid);
      // Re-checked AFTER the RPC: `sb.seedPrompts` awaits `requireSupabaseSession()` of its own, so
      // a switch can land inside the call even though the scope was current before it. Skipping
      // the stamp keeps the profile seedable, so the account these answers belong to can still
      // be seeded on its next bootstrap rather than being locked out by a `seededAt` written
      // for someone else.
      //
      // It does NOT unsend the RPC. `seed_prompts` is scoped to `auth.uid()` server-side, so a
      // switch inside that call seeds the new account from this profile's answers; closing that
      // needs the RPC to name the account it is seeding, which is a server contract change.
      if (!session.isCurrent()) return;
      await saveOnboardingProfile({ ...profile, seededAt: Date.now() });
    } catch (e) {
      // Best-effort: client-templated prompts already cover the gap.
      Sentry.captureException(toError(e), { tags: { module: 'journal', flow: 'seedPrompts' } });
    }
  },

  addEntry: async (transcript, audioDuration, promptId, hooks) => {
    const { uid } = get();
    if (!uid) throw new Error('Not authenticated');
    const session = captureSession(() => get().sessionIdentity());
    const trimmed = transcript.trim();
    if (!trimmed) throw new Error('Cannot save an empty entry');
    // Capture the server-assigned id from whichever backend admits the entry. It
    // is the reconciliation key for the kill-safe guard below (both submit_entry
    // and Firestore addDoc return the new id).
    let entryId: string;
    if (USE_SUPABASE) {
      try {
        entryId = await withStoreTimeout(
          // The recording account when a job supplied one, else the account this action started
          // under. Never the live uid read later: that is how a drained take would be accepted
          // into whichever account is signed in by then (GOO-557).
          sb.submitEntry(trimmed, audioDuration, promptId, hooks?.clientKey, hooks?.subject, hooks?.expectedUid ?? uid),
          SUBMIT_TIMEOUT_MS,
          SUBMIT_TIMEOUT_MESSAGE,
        );
      } catch (e) {
        // Deliberately NOT reconciling a timeout against an existing entry here.
        // withStoreTimeout is a bare Promise.race with no AbortController, so it can
        // neither cancel the RPC nor learn whether the server committed — a timeout
        // proves nothing. Matching a timed-out submit to an entry by transcript text
        // would resolve this promise, which makes the drain take its SUCCESS path and
        // delete the WAV (services/recording.ts), where throwing retains it for Retry.
        // Trading a recoverable duplicate for an unrecoverable deletion is the wrong
        // direction, and it inverts the rule audioCleanupPolicy.ts sets for this exact
        // decision: destroy a take only on proof, never on inference.
        //
        // The duplicate this guards against is instead prevented upstream, by the
        // submittedEntryId stamped on the durable job the moment submit returns. The
        // remaining window (submit committed, client saw a timeout) needs a real
        // idempotency key on submit_entry to close — see the PR discussion.

        // Expected gate rejections (trial/quota) are handled by the paywall, not
        // bugs — only capture genuine save failures. session_mismatch is expected too: it is
        // the server refusing a save for an account the session has already switched away
        // from, which is the guard doing its job (GOO-557).
        if (!isExpectedGateRejection(e) && !isSessionMismatch(e)) {
          // Supabase/Postgrest errors are bare objects ({message,code,details,
          // hint}); capturing them directly yields a useless "keys: message"
          // event, so surface the real fields here and attach them to Sentry.
          const pgErr = e as { message?: string; code?: string; details?: string; hint?: string };
          if (__DEV__) {
            console.error('[goodparts] submitEntry failed:', {
              message: pgErr?.message,
              code: pgErr?.code,
              details: pgErr?.details,
              hint: pgErr?.hint,
            });
          }
          Sentry.captureException(toError(e), {
            tags: { flow: 'submitEntry', code: pgErr?.code },
            extra: { message: pgErr?.message, details: pgErr?.details, hint: pgErr?.hint },
          });
        }
        throw e;
      }
    } else {
      const ref = await withStoreTimeout(
        addDoc(collection(db, 'users', uid, 'entries'), {
          transcript: trimmed,
          status: 'received',
          audioDuration: audioDuration ?? null,
          promptId: promptId ?? null,
          createdAt: Timestamp.now(),
        }),
        SUBMIT_TIMEOUT_MS,
        SUBMIT_TIMEOUT_MESSAGE,
      );
      entryId = ref.id;
    }
    // Bounded and swallowed for the same reason as the reload below: the submit has
    // already committed, so a slow or throwing hook must never surface as a save
    // failure — the worker retries those, which is precisely what duplicates the entry.
    // Failing to stamp submittedEntryId degrades to the pre-existing behaviour (a
    // possible duplicate if the take is retried), which is strictly better than
    // manufacturing one here.
    if (hooks?.onEntrySubmitted) {
      await withStoreTimeout(
        Promise.resolve(hooks.onEntrySubmitted(entryId)),
        SUBMIT_HOOK_TIMEOUT_MS,
        'Submit hook timed out',
      ).catch(() => {});
    }
    // The entry is already saved. Bound the refresh AND swallow a timeout: the
    // submit already succeeded, so a slow/hung reload must never surface as a save
    // failure (which the worker would retry, duplicating the entry). loadAll also
    // swallows its own errors internally.
    await withStoreTimeout(get().loadAll(), RELOAD_TIMEOUT_MS, 'Reload timed out').catch(() => {});
    // Kill-safe reconciliation guarantee. The background-transcription worker
    // resolves the pending card on the line right after `await saveEntry(...)`
    // resolves (see useRecordingFlow.onTranscribed). That resolve MUST see the
    // just-saved entry already in local `entries` — otherwise the take vanishes
    // from the feed (saved server-side, but no pending card AND no row) until a
    // later full load, and buildJournalFeed does no pending<->entry cross-dedup to
    // recover it. `loadAll` can miss the row two ways: its read threw (swallowed
    // internally, never rethrown), OR an eventual-consistency read succeeded but
    // omitted the just-inserted row. Either way, if the id isn't present, insert
    // an optimistic 'received' placeholder so the row is guaranteed local when
    // resolve fires. A later loadAll / realtime update replaces `entries`
    // wholesale and dedups by id, so the real row supersedes this placeholder —
    // never a duplicate. This runs in the same macrotask as loadAll's `set`, so
    // React batching still coalesces "entry present + card gone" into one render.
    // Session-scoped for the same reason as loadAll (GOO-556): the submit and the reload
    // above are both awaited, so a switch can land before this placeholder is inserted, and
    // an entry id belonging to the previous account must not appear in the new one's feed.
    if (session.isCurrent() && !get().entries.some((e) => e.id === entryId)) {
      set((s) => ({
        entries: [
          { id: entryId, transcript: trimmed, status: 'received', createdAt: new Date() },
          ...s.entries,
        ].sort(sortByCreatedAtDesc),
      }));
    }
    return entryId;
  },

  submitAudioEntry: async (storagePath, audioDuration, promptId, hooks) => {
    const { uid } = get();
    if (!uid) throw new Error('Not authenticated');
    if (!USE_SUPABASE) throw new Error('Audio-first entries require the Supabase backend');
    const session = captureSession(() => get().sessionIdentity());
    let entryId: string;
    try {
      entryId = await withStoreTimeout(
        sb.submitAudioEntry(storagePath, audioDuration, promptId, hooks?.subject, hooks?.expectedUid ?? uid),
        SUBMIT_TIMEOUT_MS,
        SUBMIT_TIMEOUT_MESSAGE,
      );
    } catch (e) {
      // Same gate-rejection handling as addEntry: a trial/quota rejection is
      // EXPECTED (the paywall handles it), not a bug worth a Sentry report — and so is
      // session_mismatch (GOO-557).
      if (!isExpectedGateRejection(e) && !isSessionMismatch(e)) {
        const pgErr = e as { message?: string; code?: string; details?: string; hint?: string };
        if (__DEV__) {
          console.error('[goodparts] submitAudioEntry failed:', {
            message: pgErr?.message,
            code: pgErr?.code,
            details: pgErr?.details,
            hint: pgErr?.hint,
          });
        }
        Sentry.captureException(toError(e), {
          tags: { flow: 'submitAudioEntry', code: pgErr?.code },
          extra: { message: pgErr?.message, details: pgErr?.details, hint: pgErr?.hint },
        });
      }
      throw e;
    }
    // Bounded and swallowed for the same reason as the reload below: the submit has
    // already committed, so a slow or throwing hook must never surface as a save
    // failure — the worker retries those, which is precisely what duplicates the entry.
    // Failing to stamp submittedEntryId degrades to the pre-existing behaviour (a
    // possible duplicate if the take is retried), which is strictly better than
    // manufacturing one here.
    if (hooks?.onEntrySubmitted) {
      await withStoreTimeout(
        Promise.resolve(hooks.onEntrySubmitted(entryId)),
        SUBMIT_HOOK_TIMEOUT_MS,
        'Submit hook timed out',
      ).catch(() => {});
    }
    // Deliberately NOT calling get().watchPipeline(entryId) here. Doing so
    // would hand back an unsubscribe closure with nowhere to go — this action
    // has no React lifecycle to tie cleanup to, so the subscription would leak
    // for the rest of the app session (one open Realtime channel per
    // async-uploaded entry). Live tracking for this entry is instead owned by
    // `usePipelineJobs`'s ref-counted acquire/release, the same as every other
    // entry: it starts polling/subscribing once the entry's status is a
    // recognized "running" state. `STATUS_TO_STATE` (src/data/pipelineUtils.ts)
    // and `watchPipeline`'s local `stages` map both carry a 'transcribing'
    // entry, so this row is tracked from admission onward — `usePipelineJobs`
    // acquires the listener as soon as the row lands via the `loadAll()`
    // below. This path and `usePipelineJobs` can never double-subscribe,
    // because this action never acquires a subscription of its own.
    // The entry is already admitted server-side. Bound the refresh AND swallow
    // a timeout — the submit already succeeded, so a slow/hung reload must
    // never surface as a failure (the worker would retry, re-uploading the
    // WAV). loadAll also swallows its own errors internally.
    await withStoreTimeout(get().loadAll(), RELOAD_TIMEOUT_MS, 'Reload timed out').catch(() => {});
    // Same kill-safe reconciliation guarantee as addEntry's placeholder above
    // (see there for the full rationale) — useRecordingFlow's onAudioUploaded
    // resolves the pending card on the line right after `await
    // submitAudioEntry(...)` resolves, and that resolve MUST see the
    // just-admitted entry already in local `entries` or the take vanishes from
    // the feed until a later full load. The seed status here is 'transcribing',
    // not 'received': that's the status the server actually assigns an
    // audio-first entry, and a 'received' placeholder would misrepresent its
    // real stage — 'transcribing' has its own STATUS_TO_STATE mapping and
    // leading ENTRY_STAGES entry, so it renders correctly. There's no
    // transcript text yet either — the server transcribes this one
    // asynchronously — so it seeds empty.
    // Same session scoping as addEntry's placeholder (GOO-556).
    if (session.isCurrent() && !get().entries.some((e) => e.id === entryId)) {
      set((s) => ({
        entries: [
          { id: entryId, transcript: '', status: 'transcribing', createdAt: new Date() },
          ...s.entries,
        ].sort(sortByCreatedAtDesc),
      }));
    }
    return entryId;
  },

  // --- Background-transcription pending cards ---------------------------------
  // Thin wrappers over the PURE pendingTranscriptions.ts reducer (add/fail/
  // resolve). The transcribe->save->resolve sequence is orchestrated by
  // useRecordingFlow's onTranscribed wiring: `await saveEntry(...)` runs addEntry
  // (submit_entry + loadAll INSERTS the real entry), THEN resolvePendingTranscription
  // fires on the next line. Both store writes (loadAll's `set({ entries })` and the
  // resolve's `set({ pendingTranscriptions })`) land in the same macrotask with no
  // awaited I/O between them, so React batching coalesces them into ONE render —
  // the real entry present AND the pending card gone, never a duplicate frame.
  clearPendingTranscriptions: () =>
    set((s) => ({
      pendingTranscriptions: pendingTranscriptionsAfterSessionChange(s.pendingTranscriptions),
    })),
  addPendingTranscription: (pending) =>
    set((s) => ({ pendingTranscriptions: addPending(s.pendingTranscriptions, pending) })),
  failPendingTranscription: (jobId, error) =>
    set((s) => ({ pendingTranscriptions: failPending(s.pendingTranscriptions, jobId, error) })),
  markOfflineTranscription: (jobId) =>
    set((s) => ({ pendingTranscriptions: markOfflinePending(s.pendingTranscriptions, jobId) })),
  resolvePendingTranscription: (jobId) =>
    set((s) => ({ pendingTranscriptions: resolvePending(s.pendingTranscriptions, jobId) })),

  loadAll: async () => {
    const { uid } = get();
    if (!uid) return;
    // Captured before the fetches start, checked before each write: six requests fan out
    // below and the store is written when they resolve, so a sign-out or an account switch
    // in between would otherwise land the old session's rows under the new one (GOO-556).
    const session = captureSession(() => get().sessionIdentity());
    // Taken before any await, so the order is the order the loads started in (GOO-523).
    const ticket = loads.begin();
    try {
      set({ isLoading: true });

      if (USE_SUPABASE) {
        // Reload at least as many entries as are currently loaded, so a refresh
        // after the user has scrolled (loadMoreEntries) doesn't snap the feed
        // back to the first page and discard the pages they paged in.
        const reloadLimit = Math.min(Math.max(PAGE_SIZE, get().entries.length), MAX_RELOAD);
        const [e, p, m, i, prof, prompts] = await Promise.all([
          // Fetch one extra row so hasMore is exact: a full page equal to the
          // total would otherwise look like "more remain". The probe is trimmed off.
          sb.loadEntries(reloadLimit + 1),
          sb.loadParts(20),
          sb.loadMentions(20),
          // Guarded for the same reason as the two below it, and learned the
          // hard way: this was the only unguarded member of the Promise.all, so
          // when loadInsights threw on an undeployed evidence join it rejected
          // the whole batch and the catch blanked entries, parts and mentions
          // too. Insights are not more critical than the feed.
          //
          // Reported rather than swallowed. loadInsights already absorbs the one
          // EXPECTED failure itself (PGRST200, the undeployed evidence join), so
          // anything arriving here is unexpected — an RLS denial, an expired JWT
          // — and would otherwise be indistinguishable from a user who simply
          // has no insights yet.
          sb.loadInsights(20).catch((e) => {
            Sentry.captureException(toError(e), {
              tags: { module: 'journal', flow: 'initialize', operation: 'loadInsights' },
            });
            return [];
          }),
          // A profile-fetch failure must not blank the whole screen; keep the
          // current trial count + subscription status for this load.
          sb.loadProfile().catch(() => ({
            trialEntriesUsed: get().trialEntriesUsed,
            subscriptionStatus: get().subscriptionStatus,
          })),
          // Prompts are non-critical; keep the current set on a fetch failure.
          sb.loadPrompts(20).catch(() => get().serverPrompts),
        ]);
        // More pages remain iff the probe row came back; trim it before mapping.
        const hasMore = e.length > reloadLimit;
        const reloaded = hasMore ? e.slice(0, reloadLimit) : e;
        // toFSEntry carries per-entry parts (loadEntries embeds their roles) so
        // the role filter pills actually match entries (GOO-311).
        const sbEntries: FSEntry[] = reloaded.map(toFSEntry);
        const sbParts: FSPart[] = p.map((x) => ({
          id: x.id, name: x.name, canonicalName: x.canonicalName, roleCategory: x.roleCategory,
          description: x.description, summary: x.summary, frequency: x.frequency,
          // Part.color is string | null (GOO-437); FSPart keeps `color?: string`.
          firstSeen: x.firstSeen, lastSeen: x.lastSeen, color: x.color ?? undefined,
        }));
        const sbMentions: FSMention[] = m.map((x) => ({
          id: x.id, name: x.name, canonicalName: x.canonicalName || x.name,
          type: x.type, relationship: x.relationship, valence: x.valence, frequency: x.frequency,
          firstMentioned: x.firstMentioned, lastMentioned: x.lastMentioned, summary: x.summary,
        }));
        // OR in toFSInsight, never assignment: a read this session outranks a server row
        // fetched before the write landed. Monotonic, so it can only agree with server.
        const sbInsights: FSInsight[] = i.map(toFSInsight);
        // A load that a newer one has already overtaken still clears the spinner, as before, but
        // writes no data: what it fetched is older than what is on screen. One that started before
        // a newer load FAILED writes its data but leaves that error standing (GOO-523; see
        // loadSequence.ts).
        session.write(() => {
          const write = loads.claimSuccess(ticket);
          if (write === 'skip') {
            set({ isLoading: false });
            return;
          }
          set({
            entries: sbEntries.sort(sortByCreatedAtDesc),
            parts: sbParts, mentions: sbMentions, insights: sbInsights,
            trialEntriesUsed: prof.trialEntriesUsed,
            subscriptionStatus: prof.subscriptionStatus,
            serverPrompts: prompts,
            hasMoreEntries: hasMore,
            isLoadingMore: false, entriesPageError: null,
            isLoading: false,
            loadsApplied: get().loadsApplied + 1,
            ...(write === 'apply' ? { error: null } : {}),
          });
        });
        return;
      }

      const [entrySnap, partSnap, mentionSnap, insightSnap] = await Promise.all([
        getDocs(query(collection(db, 'users', uid, 'entries'), orderBy('createdAt', 'desc'), limit(50))),
        getDocs(query(collection(db, 'users', uid, 'parts'), orderBy('frequency', 'desc'), limit(20))),
        getDocs(query(collection(db, 'users', uid, 'persons'), orderBy('frequency', 'desc'), limit(20))),
        getDocs(query(collection(db, 'users', uid, 'insights'), orderBy('createdAt', 'desc'), limit(20))),
      ]);

      const entries: FSEntry[] = [];
      entrySnap.forEach((d) => {
        const data = d.data();
        entries.push({
          id: d.id, transcript: data.transcript || '',
          status: data.status || 'unknown',
          title: typeof data.title === 'string' ? data.title : undefined,
          partsCount: data.partsCount,
          parts: data.parts ? (data.parts as Array<{ name: string; roleCategory: string }>).map((p) => ({ ...p, roleCategory: p.roleCategory.toLowerCase() })) : undefined,
          analysis: data.analysis, createdAt: dateFromTimestamp(data.createdAt),
          updatedAt: dateFromTimestamp(data.updatedAt),
          analysisError: typeof data.analysisError === 'string' ? data.analysisError : undefined,
        });
      });

      const parts: FSPart[] = [];
      partSnap.forEach((d) => {
        const data = d.data();
        parts.push({
          id: d.id, name: data.name || '', canonicalName: data.canonicalName || data.name || '',
          roleCategory: data.roleCategory || 'unknown', description: data.description,
          frequency: data.frequency, firstSeen: dateFromTimestamp(data.firstSeen),
          lastSeen: dateFromTimestamp(data.lastSeen),
          // GOO-437: doc-supplied color or nothing — the old roleCategoryToColor
          // fallback froze the light hex into the model, defeating dark mode.
          // Render sites fall back through the theme instead (same as loadPart).
          color: typeof data.color === 'string' ? data.color : undefined,
        });
      });

      const mentions: FSMention[] = [];
      mentionSnap.forEach((d) => {
        const data = d.data();
        mentions.push({
          id: d.id, name: data.name || '', canonicalName: data.canonicalName || data.name || '',
          // Coerce the untyped Firestore fields to strings — a malformed/old doc could
          // hold a non-string, which would throw when mentionSubtypeLabel trims it.
          type: (typeof data.type === 'string' ? data.type : 'person') as FSMention['type'],
          relationship: typeof data.relationship === 'string' ? data.relationship.trim() || undefined : undefined,
          valence: typeof data.valence === 'number' ? data.valence : undefined,
          frequency: data.frequency,
          associatedPartIds: data.associatedPartIds,
          firstMentioned: dateFromTimestamp(data.firstMentioned),
          lastMentioned: dateFromTimestamp(data.lastMentioned),
          summary: data.summary,
        });
      });

      const insights: FSInsight[] = [];
      insightSnap.forEach((d) => {
        const data = d.data();
        insights.push({
          id: d.id, type: data.type || '', title: data.title || '',
          // GOO-438: `|| undefined` (not a hex) — absent lets the theme decide.
          body: data.body || '', icon: data.icon || '',
          // typeof-guarded like the block's other Firestore strings: a truthy
          // non-string (old/malformed write) must not reach the renderer as a colour.
          accentColor: typeof data.accentColor === 'string' && data.accentColor ? data.accentColor : undefined,
          detailBody: typeof data.detailBody === 'string' ? data.detailBody : undefined,
          priority: data.priority || 0, isRead: data.isRead || false,
          createdAt: dateFromTimestamp(data.createdAt),
          // The legacy Firestore path has no insight_entries equivalent, so insights
          // there simply carry no evidence and render as they always have.
          evidence: [],
          parts: [],
        });
      });

      session.write(() => {
        const write = loads.claimSuccess(ticket);
        if (write === 'skip') {
          set({ isLoading: false });
          return;
        }
        set({
          entries: entries.sort(sortByCreatedAtDesc), parts, mentions, insights,
          // The legacy Firestore path loads a single page and does not paginate.
          hasMoreEntries: false, isLoadingMore: false, entriesPageError: null,
          isLoading: false,
          loadsApplied: get().loadsApplied + 1,
          ...(write === 'apply' ? { error: null } : {}),
        });
      });
    } catch (e) {
      // GOO-507: capture the normalized Error, never the raw thrown value —
      // Supabase/Firestore reject with plain objects, and a raw capture produced
      // production events titled "loadAll" with an empty message and no stack.
      // `extra.thrown` keeps the original value's shape (Sentry serializes it)
      // so a message-less throw is still diagnosable.
      Sentry.captureException(toError(e), { tags: { flow: 'loadAll' }, extra: { thrown: e } });
      // A full reload supersedes any prior pagination state: clear the load-more
      // spinner AND the stale page error (the failure is surfaced via `error`),
      // so the footer retry doesn't linger alongside the full-reload error.
      // Scoped like the success paths, and for the same reason: a failure belonging to the
      // previous session must not paint an error banner over the new one's journal, nor
      // clear an isLoading that the new session's own load has just set.
      // And ordered like them: an overtaken load's failure must not paint an error over a newer
      // load's journal. A failure does not advance the order, so an older load that succeeds after
      // it still shows its journal, but it leaves this error standing, because the error is what
      // tells the foreground load retry to fetch what this load was meant to (GOO-523).
      session.write(() => set(loads.mayWriteFailure(ticket)
        ? { error: String(e), isLoading: false, isLoadingMore: false, entriesPageError: null }
        : { isLoading: false }));
    }
  },

  retryPendingMerge: async () => {
    // The Firebase fallback mints no claims.
    if (!USE_SUPABASE) return;
    await mergeClaimRetry.run();
  },

  dismissPendingMergeFailureNotice: () => set({ pendingMergeFailureNotice: null }),

  loadMoreEntries: async () => {
    // Supabase-only (the legacy Firestore path doesn't paginate). The UI gates
    // this on network state, so no offline guard is needed here.
    const { entries, isLoadingMore, hasMoreEntries } = get();
    if (!USE_SUPABASE || isLoadingMore || !hasMoreEntries) return;
    const cursor = nextCursor(entries);
    if (!cursor) return;
    // The cursor check below is not a session check. It catches a concurrent loadAll, but a
    // sign-in switch leaves `entries` populated (initialize() used to swap the uid without
    // clearing), so an old page could match the cursor and append onto the new account's feed
    // (GOO-556).
    const session = captureSession(() => get().sessionIdentity());
    // The full load this page is being fetched against. See the check after the fetch.
    const loadMark = loads.appliedMark();
    const generation = ++loadMoreGeneration;
    set({ isLoadingMore: true, entriesPageError: null });
    try {
      const page = (await sb.loadMoreEntries(cursor, PAGE_SIZE)).map(toFSEntry);
      if (!session.isCurrent()) return;
      const current = get().entries;
      // A concurrent loadAll (e.g. pipeline completion) may have replaced the feed
      // while this page was in flight. If the tail cursor moved, our page was
      // fetched against a stale position — drop it rather than append onto a
      // different list (loadAll already reset isLoadingMore).
      //
      // The cursor alone misses a reload that kept the same tail: after a merge, every reclaimed
      // row can be older than the tail, so the reload shows the same last entry while rows now
      // exist between it and this page. Appending would page straight past them. So a page is also
      // dropped if any full load has written since it was requested (GOO-523).
      if (nextCursor(current) !== cursor || loads.appliedMark() !== loadMark) {
        // The full load that replaced the feed already cleared the footer spinner, and a page
        // request started since then owns it now. Clearing it here would let the list request that
        // page a second time.
        if (generation === loadMoreGeneration) set({ isLoadingMore: false });
        return;
      }
      const merged = appendPage(current, page);
      session.write(() =>
        set({
          entries: merged,
          // More remain only if a FULL page came back that actually added rows. The
          // precise created_at cursor means no re-fetched duplicates; appendPage
          // still dedups defensively, and requiring net-new rows guards termination.
          hasMoreEntries: merged.length > current.length && computeHasMore(page.length, PAGE_SIZE),
          isLoadingMore: false,
        }),
      );
    } catch (e) {
      Sentry.captureException(toError(e), {
        tags: { module: 'journal', operation: 'load_more', flow: 'feed' },
      });
      // Keep the loaded entries visible; the feed footer surfaces a retry. Scoped like the
      // success path: a page error from the previous account must not put a retry footer on
      // the new account's feed. And, like the dropped-page branch, only while no newer page
      // request owns the footer: a request a full load overtook must not clear the newer one's
      // spinner or put a stale retry footer over it (GOO-523).
      if (generation !== loadMoreGeneration) return;
      session.write(() => set({ isLoadingMore: false, entriesPageError: 'Could not load more entries.' }));
    }
  },

  subscribeServerPrompts: () => {
    // Supabase-only realtime; the legacy Firestore path doesn't sync prompts live.
    if (!USE_SUPABASE) return () => {};
    let unsub: (() => void) | null = null;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let reqGen = 0;
    const reloadPrompts = () => {
      // Catches the post-enrichment suggest-prompts write that lands after the
      // entry is already 'enriched'. A generation guard drops out-of-order
      // responses so an overlapping reload can't apply stale prompts. Keep
      // current prompts on failure (no error state).
      // Session-scoped as well as generation-scoped. `usePromptSync` stays mounted across a
      // sign-in — `isAuthenticated` is true for the anonymous session too — so a reload
      // started for the previous account would otherwise set its prompts after the switch
      // (GOO-556). `reqGen` only orders reloads within one session; it says nothing about
      // which account asked.
      const gen = ++reqGen;
      const session = captureSession(() => get().sessionIdentity());
      void sb.loadPrompts(20)
        .then((prompts) => {
          if (!cancelled && gen === reqGen) session.write(() => set({ serverPrompts: prompts }));
        })
        .catch(() => {});
    };
    const scheduleReload = () => {
      if (cancelled) return;
      // Trailing debounce: the worker writes several prompt rows in a burst, so
      // reset on each change and fire once, 500ms after the last one.
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; reloadPrompts(); }, 500);
    };
    sb.subscribePrompts(scheduleReload)
      .then((fn) => { if (cancelled) fn(); else unsub = fn; })
      .catch((e) => {
        Sentry.captureException(toError(e), {
          tags: { module: 'journal', operation: 'subscribe_prompts', flow: 'prompts' },
        });
      });
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      unsub?.();
    };
  },

  watchPipeline: (entryId) => {
    const { uid } = get();
    if (!uid) return () => {};
    // Every write below — realtime rows, polling ticks, give-up, listener errors — lands through
    // callbacks that outlive an account switch: `usePipelineJobs` tears these watchers down in a
    // later React effect, after the auth subscription has already cleared the maps. Without the
    // scope, a queued callback for the previous account repopulates pipelineStatuses and
    // pipelineErrors and triggers its loadAll under the new one (GOO-556).
    const session = captureSession(() => get().sessionIdentity());
    // This map recognizes a status and carries its fraction — nothing else. Both
    // of those come from somewhere shared rather than being restated here.
    //
    // Fractions come from STATUS_BASELINE_FRACTION: usePipelineJobs uses the SAME
    // number whether it came from a live snapshot (this map) or the pre-snapshot
    // baseline, and it must satisfy that table's stage-band invariant either way.
    // Two hand-maintained copies drifted once already when a stage was added —
    // one source of truth.
    //
    // Labels are NOT here at all. A `displayName` used to sit on these very lines
    // and disagreed with `ENTRY_STAGES[].gentle` on all seven shared stages, so
    // the feed and the entry screen named the same stage differently (GOO-428).
    // Callers resolve copy through `stageLabelForStatus`.
    const stages: Record<string, { fraction: number | null }> = {
      transcribing: { fraction: STATUS_BASELINE_FRACTION.transcribing },
      received: { fraction: STATUS_BASELINE_FRACTION.received },
      cleaning: { fraction: STATUS_BASELINE_FRACTION.cleaning },
      analyzing: { fraction: STATUS_BASELINE_FRACTION.analyzing },
      detecting_persons: { fraction: STATUS_BASELINE_FRACTION.detecting_persons },
      mapping: { fraction: STATUS_BASELINE_FRACTION.mapping },
      forecasting: { fraction: STATUS_BASELINE_FRACTION.forecasting },
      synthesizing: { fraction: STATUS_BASELINE_FRACTION.synthesizing },
      enriched: { fraction: STATUS_BASELINE_FRACTION.enriched },
      failed: { fraction: null },
    };

    // Shared applier — Firestore snapshots and Supabase realtime both feed it.
    const apply = (status: string, updatedAtMs: number | undefined, rawError: unknown) => {
      if (!session.isCurrent()) return;
      const stage = stages[status];
      const isTerminal = status === 'enriched' || status === 'failed';
      const finishedAt = isTerminal ? (updatedAtMs ?? Date.now()) : undefined;
      const errorMessage =
        status === 'failed' && typeof rawError === 'string' ? rawError : undefined;
      // Nothing to do for an unrecognized status with no error to clear — skip the
      // set() so we don't notify subscribers with an unchanged state.
      if (!stage && !(entryId in get().pipelineErrors)) return;
      // Single update: a healthy event clears any transient listener error (even
      // for an unrecognized status), and a recognized stage updates the status.
      set((s) => {
        const next: Partial<JournalState> = {};
        if (entryId in s.pipelineErrors) {
          const nextErrors = { ...s.pipelineErrors };
          delete nextErrors[entryId];
          next.pipelineErrors = nextErrors;
        }
        if (stage) {
          const prev = s.pipelineStatuses[entryId];
          // Failed-first falls back to 'received' so the UI reports failure at the
          // entry-ingest stage rather than rendering stage 0 mute.
          const lastStageKey = isTerminal
            ? (prev?.lastStageKey ?? prev?.status ?? 'received')
            : status;
          next.pipelineStatuses = {
            ...s.pipelineStatuses,
            [entryId]: { status, ...stage, finishedAt, errorMessage, lastStageKey },
          };
        }
        return next;
      });
      if (stage && isTerminal && !get().isLoading) {
        void get().loadAll().catch((e) => {
          Sentry.captureException(toError(e), { tags: { flow: 'loadAllAfterPipeline', entryId } });
        });
      }
    };

    if (USE_SUPABASE) {
      let unsub: (() => void) | null = null;
      let cancelled = false;
      let done = false; // terminal status seen — ignore late channel errors
      let pollTimer: ReturnType<typeof setInterval> | null = null;
      const stopPolling = () => {
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      };
      const feed = (row: { status: string; updated_at: string | null; analysis_error: string | null }) => {
        try {
          apply(
            row.status || 'unknown',
            row.updated_at ? new Date(row.updated_at).getTime() : undefined,
            row.analysis_error,
          );
          // Terminal from either source (realtime or poll) ends all tracking, so a
          // late channel close can't restart polling / re-trigger loadAll.
          if (row.status === 'enriched' || row.status === 'failed') {
            done = true;
            stopPolling();
          }
        } catch (e) {
          Sentry.captureException(toError(e), { tags: { flow: 'pipelineSnapshot', entryId } });
        }
      };
      // A realtime channel close/timeout is a transport hiccup (e.g. the WebSocket
      // idling out across a long pipeline stage), NOT a pipeline failure — the
      // worker keeps running and the entry still reaches `enriched`. Fall back to
      // polling the row until it's terminal instead of surfacing a fake failure.
      // Polling re-auths via getEntryStatus, so it also recovers from token expiry.
      let polling = false; // in-flight guard — never overlap getEntryStatus calls
      let pollCount = 0; // shared ceiling across the whole watch lifetime
      const POLL_MAX = 150; // ceiling on poll attempts (~10 min at 4s spacing)
      const giveUp = () => {
        if (!session.isCurrent()) return;
        // Gave up live tracking (ceiling reached, incl. persistent errors) — one
        // authoritative refresh so the UI isn't stranded on a stale stage, stop.
        // Mark done so a later channel error can't restart polling / re-run this.
        done = true;
        stopPolling();
        // Drop the now-stale live status so the UI falls back to the authoritative
        // entry.status from loadAll() instead of freezing on the last polled stage.
        if (entryId in get().pipelineStatuses) {
          set((s) => {
            const next = { ...s.pipelineStatuses };
            delete next[entryId];
            return { pipelineStatuses: next };
          });
        }
        if (!get().isLoading) {
          void get().loadAll().catch((e) => {
            Sentry.captureException(toError(e), { tags: { flow: 'pipelinePollGiveUp', entryId } });
          });
        }
      };
      const tick = async () => {
        // Bail if stopped (cleared interval may have a callback already queued) or
        // a request is still in flight.
        if (cancelled || polling || pollTimer === null) return;
        // Before ANY supabase call, and stopping the timer rather than just skipping this tick.
        // React tears this watcher down in a later effect than the auth change, so a queued tick
        // can still fire after sign-out. Its getEntryStatus call can no longer create a session
        // (GOO-559), but a dead watcher should neither make the request nor keep ticking
        // (GOO-556).
        if (!session.isCurrent()) {
          stopPolling();
          return;
        }
        // Ceiling check runs before the request, so persistent errors can't bypass it.
        if (pollCount >= POLL_MAX) return giveUp();
        polling = true;
        try {
          pollCount += 1;
          const row = await sb.getEntryStatus(entryId);
          // Bail if cancelled or polling was stopped (terminal / realtime resumed)
          // while this request was in flight — don't apply a stale result.
          if (cancelled || pollTimer === null) return;
          if (!row) {
            // Entry is gone (deleted / not visible) — terminal, so a later channel
            // error can't restart polling.
            done = true;
            stopPolling();
            return;
          }
          feed(row); // feed() stops polling + marks done on a terminal status
        } catch (e) {
          Sentry.captureException(toError(e), { tags: { flow: 'pipelinePoll', entryId } });
        } finally {
          polling = false;
        }
      };
      const startPolling = () => {
        // A stale watcher must not start the timer at all: every tick would issue a request
        // for a session that is gone (GOO-556).
        if (pollTimer || cancelled || done || !session.isCurrent()) return;
        pollTimer = setInterval(() => void tick(), 4000);
      };
      const onErr = (_reason: string) => {
        if (!session.isCurrent()) return;
        // Don't mark the entry failed — recover progress by polling, unless we've
        // already reached a terminal status (ignore a late channel close).
        if (done) return;
        startPolling();
      };
      let gotRealtime = false;
      void sb
        .subscribeEntryStatus(
          entryId,
          (row) => {
            gotRealtime = true;
            stopPolling(); // realtime is back — stop the fallback poll
            feed(row);
          },
          onErr,
        )
        .then(async (u) => {
          // subscribeEntryStatus awaited a session read before resolving, so the session may
          // have moved. Tear the channel down rather than seed through a dead watcher.
          if (cancelled || !session.isCurrent()) {
            u();
            return;
          }
          unsub = u;
          // Realtime only delivers future UPDATEs — seed the current status once,
          // but skip if a realtime update already landed (avoid a stale overwrite).
          try {
            const row = await sb.getEntryStatus(entryId);
            if (row && !cancelled && !gotRealtime && session.isCurrent()) feed(row);
          } catch (e) {
            Sentry.captureException(toError(e), { tags: { flow: 'pipelineSeed', entryId } });
          }
        })
        .catch((err) => {
          Sentry.captureException(toError(err), { tags: { flow: 'pipelineListener', entryId } });
          if (!session.isCurrent()) return;
          // Listener failed to attach — poll as a fallback rather than erroring out.
          startPolling();
        });
      return () => {
        cancelled = true;
        stopPolling();
        unsub?.();
      };
    }

    const ref = doc(db, 'users', uid, 'entries', entryId);
    return onSnapshot(
      ref,
      (snap) => {
        try {
          if (!snap.exists()) return;
          const data = snap.data();
          apply(data.status || 'unknown', dateFromTimestamp(data.updatedAt)?.getTime(), data.analysisError);
        } catch (e) {
          Sentry.captureException(toError(e), { tags: { flow: 'pipelineSnapshot', entryId } });
        }
      },
      (err) => {
        Sentry.captureException(toError(err), { tags: { flow: 'pipelineListener', entryId } });
        if (!session.isCurrent()) return;
        set((s) => ({
          pipelineErrors: { ...s.pipelineErrors, [entryId]: err.message || String(err) },
        }));
      }
    );
  },

  retryEntry: async (entryId) => {
    const { uid } = get();
    if (!uid) throw new Error('Not authenticated');
    if (USE_SUPABASE) {
      await sb.reanalyzeEntry(entryId);
    } else {
      const ref = doc(db, 'users', uid, 'entries', entryId);
      await updateDoc(ref, { status: 'received', analysisError: null, updatedAt: Timestamp.now() });
    }
    set((s) => {
      const nextErrors = { ...s.pipelineErrors };
      delete nextErrors[entryId];
      const nextStatuses = { ...s.pipelineStatuses };
      delete nextStatuses[entryId];
      return { pipelineErrors: nextErrors, pipelineStatuses: nextStatuses };
    });
    await get().loadAll();
  },

  // Part management (Supabase-only — parts are server-owned; the RPCs are the
  // owner-scoped write path). Each reloads so the parts list reflects the change.
  renamePart: async (partId, name) => {
    if (!USE_SUPABASE) throw new Error('Parts management requires the Supabase backend');
    const result = await sb.renamePart(partId, name);
    // On collision the server did NOT mutate — leave the list as-is; the caller
    // decides whether to merge. Only reload when the rename actually applied.
    if (!result.collision) await get().loadAll();
    return result;
  },
  suggestPartNames: async (partId, limit) => {
    if (!USE_SUPABASE) throw new Error('Parts management requires the Supabase backend');
    // Read-only (no store mutation) — the caller applies a pick via renamePart. Scoped anyway:
    // the caller RENDERS these suggestions, and a pick applies renamePart to a part id from
    // the previous account (GOO-556).
    const session = captureSession(() => get().sessionIdentity());
    const suggestions = await sb.suggestPartNames(partId, limit);
    // 'insufficient' is the existing shape for "nothing to offer", so a dropped response
    // renders as the empty state the caller already handles rather than a new one.
    return session.isCurrent() ? suggestions : { suggestions: [], source: 'insufficient' };
  },
  deletePart: async (partId) => {
    if (!USE_SUPABASE) throw new Error('Parts management requires the Supabase backend');
    await sb.deletePart(partId);
    await get().loadAll();
  },
  mergeParts: async (primaryId, secondaryId, name) => {
    if (!USE_SUPABASE) throw new Error('Parts management requires the Supabase backend');
    await sb.mergeParts(primaryId, secondaryId, name ?? null);
    await get().loadAll();
  },
  renamePerson: async (personId, name) => {
    if (!USE_SUPABASE) throw new Error('Mentions management requires the Supabase backend');
    const result = await sb.renamePerson(personId, name);
    // On collision the server did NOT mutate — leave the list as-is; the caller decides
    // whether to merge. Same contract as renamePart.
    if (!result.collision) await get().loadAll();
    return result;
  },
  updatePersonRelationship: async (personId, relationship) => {
    if (!USE_SUPABASE) throw new Error('Mentions management requires the Supabase backend');
    await sb.updatePersonRelationship(personId, relationship);
    await get().loadAll();
  },
  mergePersons: async (primaryId, secondaryId) => {
    if (!USE_SUPABASE) throw new Error('Merging people requires the Supabase backend');
    await sb.mergePersons(primaryId, secondaryId);
    await get().loadAll();
  },
  getUndoableMerge: async (primaryId) => {
    if (!USE_SUPABASE) throw new Error('Parts management requires the Supabase backend');
    // Scoped for the same reason as suggestPartNames: the caller offers an Undo built from
    // this merge id, and undoing the previous account's merge is a write, not just a render
    // (GOO-556).
    const session = captureSession(() => get().sessionIdentity());
    const merge = await sb.getUndoableMerge(primaryId);
    return session.isCurrent() ? merge : null;
  },
  undoMerge: async (mergeId) => {
    if (!USE_SUPABASE) throw new Error('Parts management requires the Supabase backend');
    await sb.undoMerge(mergeId);
    await get().loadAll();
  },
  resolvePrompt: async (promptId, status) => {
    if (!USE_SUPABASE) throw new Error('Parts management requires the Supabase backend');
    await sb.resolvePrompt(promptId, status);
    // Drop the retired prompt locally so the suggestion clears immediately,
    // without waiting for the next loadAll. Functional set so a concurrent
    // loadAll() finishing during the await can't clobber the filtered list.
    set((state) => ({ serverPrompts: state.serverPrompts.filter((p) => p.id !== promptId) }));
  },
  retireServerPrompt: (promptId) =>
    set((state) => ({ serverPrompts: state.serverPrompts.filter((p) => p.id !== promptId) })),
  markInsightRead: (insightId) => {
    const target = get().insights.find((i) => i.id === insightId);
    // Already read, or gone — nothing to write and nothing to re-render. Guarding here
    // rather than in the callers keeps every surface that shows an insight from having to
    // remember it, and stops a re-render loop if one ever calls this from an effect.
    if (!target || target.isRead) return;
    // Recorded BEFORE the set, so a loadAll that resolves between here and the server
    // write still sees it — the window this closes is small but it is the whole bug.
    locallyReadInsightIds.add(insightId);
    set((state) => ({
      insights: state.insights.map((i) => (i.id === insightId ? { ...i, isRead: true } : i)),
    }));
    if (!USE_SUPABASE) return;
    void sb.markInsightRead(insightId).catch((e) => {
      // Normalised to an Error like the rest of this file, so Sentry groups these together
      // and gets a stack rather than a stringified object.
      Sentry.captureException(toError(e), {
        tags: { module: 'journal', flow: 'markInsightRead' },
        extra: { insightId },
      });
    });
  },

  loadInsight: async (insightId) => {
    const { uid } = get();
    if (!uid) return null;
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      try {
        const insight = await sb.loadInsight(insightId);
        if (!insight) return null;
        const mapped = toFSInsight(insight);
        // Scoped like loadAll (GOO-556). Returning null rather than the insight is part of
        // the guard: the caller is a detail screen belonging to the session that asked, and
        // handing it another account's row to render would leak it even though the store was
        // never written.
        if (!session.write(() => set((state) => state.insights.some((item) => item.id === mapped.id)
          ? state
          : { insights: [...state.insights, mapped] }))) return null;
        return mapped;
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadInsight', insightId } });
        // Rejected, not null: null is how the insight screen knows the row is gone, so a
        // swallowed outage read as "no longer available" and its Retry never showed.
        return rethrowUnlessStale(e, session, null);
      }
    }
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'insights', insightId));
      if (!snap.exists()) return null;
      const data = snap.data();
      const insight: FSInsight = {
        id: snap.id,
        type: data.type || '',
        title: data.title || '',
        body: data.body || '',
        detailBody: typeof data.detailBody === 'string' ? data.detailBody : undefined,
        icon: data.icon || '',
        // GOO-438: `|| undefined` (not a hex) — absent lets the theme decide.
        accentColor: typeof data.accentColor === 'string' && data.accentColor ? data.accentColor : undefined,
        priority: data.priority || 0,
        isRead: data.isRead || locallyReadInsightIds.has(snap.id),
        createdAt: dateFromTimestamp(data.createdAt),
        evidence: [],
        parts: [],
      };
      // Same session scoping as the Supabase branch above (GOO-556).
      if (!session.write(() => set((state) => state.insights.some((item) => item.id === insight.id)
        ? state
        : { insights: [...state.insights, insight] }))) return null;
      return insight;
    } catch (e) {
      Sentry.captureException(toError(e), { tags: { flow: 'loadInsight', insightId } });
      return rethrowUnlessStale(e, session, null);
    }
  },

  partById: (id: string) => {
    return get().parts.find((p) => p.id === id);
  },

  loadEntryParts: async (entryId: string) => {
    const { uid } = get();
    if (!uid) return [];
    // These loaders never write the store — they hand rows straight to a detail screen, whose
    // own `alive`/`active` flag tracks unmount, not the session. So an account switch mid-flight
    // renders the previous account's part, mention or appearance under the new one. Scoped for
    // the same reason loadInsight is, and the answer is dropped rather than returned (GOO-556).
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      try {
        const rows = await sb.loadEntryParts(entryId);
        // Dropped, not returned: the session moved while this was in flight (GOO-556).
        return session.isCurrent() ? rows : [];
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadEntryParts', entryId } });
        return rethrowUnlessStale(e, session, []);
      }
    }
    try {
      const snap = await getDocs(collection(db, 'users', uid, 'entries', entryId, 'parts'));
      if (!session.isCurrent()) return [];
      const entryParts: Array<{
        partId: string;
        name: string;
        roleCategory: string;
        quote: string | null;
        sentiment: number | null;
      }> = [];
      snap.forEach((d) => {
        const data = d.data();
        entryParts.push({
          partId: data.partId || d.id,
          name: data.name || '',
          roleCategory: (data.roleCategory || 'unknown').toLowerCase(),
          quote: data.quote ?? null,
          sentiment: typeof data.sentiment === 'number' ? data.sentiment : null,
        });
      });
      return entryParts;
    } catch (e) {
      Sentry.captureException(toError(e), { tags: { flow: 'loadEntryParts', entryId } });
      return rethrowUnlessStale(e, session, []);
    }
  },

  loadEntryPersons: async (entryId: string) => {
    const { uid } = get();
    if (!uid) return [];
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      try {
        const rows = await sb.loadEntryPersons(entryId);
        // Dropped, not returned: the session moved while this was in flight (GOO-556).
        return session.isCurrent() ? rows : [];
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadEntryPersons', entryId } });
        return rethrowUnlessStale(e, session, []);
      }
    }
    try {
      const snap = await getDocs(collection(db, 'users', uid, 'entries', entryId, 'persons'));
      if (!session.isCurrent()) return [];
      const entryPersons: Array<{ personId: string | null; name: string; context: string | null }> = [];
      snap.forEach((d) => {
        const data = d.data();
        entryPersons.push({
          personId: data.personId ?? data.person_id ?? d.id,
          name: data.name || '',
          context: data.context ?? null,
        });
      });
      return entryPersons;
    } catch (e) {
      Sentry.captureException(toError(e), { tags: { flow: 'loadEntryPersons', entryId } });
      return rethrowUnlessStale(e, session, []);
    }
  },

  loadPartAppearances: async (partId: string, limit?: number) => {
    const { uid } = get();
    if (!uid) return [];
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      try {
        const rows = await sb.loadPartAppearances(partId, limit);
        // Dropped, not returned: the session moved while this was in flight (GOO-556).
        return session.isCurrent() ? rows : [];
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadPartAppearances', partId } });
        return rethrowUnlessStale(e, session, []);
      }
    }
    // Firestore has no efficient reverse entry_parts lookup (would scan every
    // entry's parts subcollection); appearances are a Supabase-only feature.
    return [];
  },

  loadPart: async (partId: string) => {
    const { uid } = get();
    if (!uid) return null;
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      try {
        const part = await sb.loadPart(partId);
        // Same drop as the list loaders above (GOO-556).
        if (!part || !session.isCurrent()) return null;
        // Part.color is string | null (GOO-437); FSPart keeps `color?: string`.
        return { ...part, color: part.color ?? undefined };
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadPart', partId } });
        return rethrowUnlessStale(e, session, null);
      }
    }
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'parts', partId));
      if (!snap.exists() || !session.isCurrent()) return null;
      const data = snap.data();
      const role = (data.roleCategory || 'unknown').toLowerCase();
      return {
        id: snap.id,
        name: data.name || '',
        canonicalName: data.canonicalName || data.name || '',
        roleCategory: role,
        description: data.description ?? undefined,
        frequency: typeof data.frequency === 'number' ? data.frequency : undefined,
        firstSeen: dateFromTimestamp(data.firstSeen) ?? undefined,
        lastSeen: dateFromTimestamp(data.lastSeen) ?? undefined,
        color: data.color ?? undefined,
      };
    } catch (e) {
      Sentry.captureException(toError(e), { tags: { flow: 'loadPart', partId } });
      return rethrowUnlessStale(e, session, null);
    }
  },

  loadMentionAppearances: async (personId: string, limit?: number) => {
    const { uid } = get();
    if (!uid) return [];
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      try {
        const rows = await sb.loadMentionAppearances(personId, limit);
        // Dropped, not returned: the session moved while this was in flight (GOO-556).
        return session.isCurrent() ? rows : [];
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadMentionAppearances', personId } });
        return rethrowUnlessStale(e, session, []);
      }
    }
    // No efficient reverse entry_persons lookup in Firestore — Supabase-only.
    return [];
  },

  loadRelatedParts: async (personId: string) => {
    const { uid } = get();
    if (!uid || !USE_SUPABASE) return [];
    const session = captureSession(() => get().sessionIdentity());
    try {
      const rows = await sb.loadRelatedParts(personId);
      // Dropped, not returned: the session moved while this was in flight (GOO-556).
      return session.isCurrent() ? rows : [];
    } catch (e) {
      Sentry.captureException(toError(e), { tags: { flow: 'loadRelatedParts', personId } });
      return rethrowUnlessStale(e, session, []);
    }
  },

  loadMention: async (personId: string) => {
    const { uid } = get();
    if (!uid) return null;
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      try {
        const m = await sb.loadMention(personId);
        if (!session.isCurrent()) return null;
        return m
          ? {
              id: m.id,
              name: m.name,
              canonicalName: m.canonicalName || m.name,
              type: m.type,
              relationship: m.relationship,
              valence: m.valence,
              frequency: m.frequency,
              firstMentioned: m.firstMentioned,
              lastMentioned: m.lastMentioned,
              summary: m.summary,
            }
          : null;
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadMention', personId } });
        return rethrowUnlessStale(e, session, null);
      }
    }
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'persons', personId));
      if (!snap.exists() || !session.isCurrent()) return null;
      const data = snap.data();
      return {
        id: snap.id,
        name: data.name || '',
        canonicalName: data.canonicalName || data.name || '',
        type: (typeof data.type === 'string' ? data.type : 'person') as
          | 'person'
          | 'pet'
          | 'place'
          | 'situation'
          | 'scenario',
        relationship: typeof data.relationship === 'string' ? data.relationship.trim() || undefined : undefined,
        valence: typeof data.valence === 'number' ? data.valence : undefined,
        frequency: typeof data.frequency === 'number' ? data.frequency : undefined,
        firstMentioned: dateFromTimestamp(data.firstMentioned) ?? undefined,
        lastMentioned: dateFromTimestamp(data.lastMentioned) ?? undefined,
        summary: data.summary ?? undefined,
      };
    } catch (e) {
      Sentry.captureException(toError(e), { tags: { flow: 'loadMention', personId } });
      return rethrowUnlessStale(e, session, null);
    }
  },
}));

/**
 * The one retry for deferred merge claims (GOO-523). Created once for the process, so the root
 * layout's triggers and the bootstrap's own redeem feed a single follow-up chain rather than one
 * per caller. Its dependencies read the store when a retry runs, not when this is created.
 */
const mergeClaimRetry = createMergeClaimRetry({
  captureScope: () => captureSession(() => useJournalStore.getState().sessionIdentity()),
  currentUid: () => useJournalStore.getState().uid,
  redeem: (isStillCurrent, expectedUid) =>
    redeemPendingMergeClaim(isStillCurrent, expectedUid, 'foreground'),
  onClaimNotice: publishPendingMergeFailureNotice,
  // Landed means the load's write applied: the store is still on the session it was loaded for, and
  // there is no error. loadAll records a failure rather than rejecting, and drops its write without
  // an error when the session moves mid-load (B -> C -> B included), so both are checked. An older
  // load that succeeds after a newer one failed keeps that error standing (loadSequence.ts), which
  // correctly reads as not landed.
  //
  // Bounded like the store's other reloads: loadAll has no deadline, and a load that never settles
  // would otherwise hold the retry attempt forever, so no follow-up would ever be scheduled. A
  // timeout reads as not landed and leaves the reload owed. The abandoned load keeps running, and
  // the load sequencer stops it overwriting a newer one if it ever settles.
  reload: async () => {
    const scope = captureSession(() => useJournalStore.getState().sessionIdentity());
    try {
      await withStoreTimeout(useJournalStore.getState().loadAll(), RELOAD_TIMEOUT_MS, 'Reload timed out');
    } catch {
      return false;
    }
    const landed = scope.isCurrent() && useJournalStore.getState().error === null;
    // The claim moved rows into this account without changing its uid, so the detail screens'
    // own fetches need the refresh the store just had (GOO-523).
    if (landed) useJournalStore.getState().markAccountDataChanged();
    return landed;
  },
  // 'inactive' counts as foreground: iOS reports it for system sheets and Notification Centre over
  // a running app, and 'unknown' at launch. Only a backgrounded app skips a follow-up.
  isForeground: () => AppState.currentState !== 'background',
});
