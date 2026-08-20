import { create } from 'zustand';
import type { ReflectSubjectRef } from '../data/reflectSubject';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from '../services/sentry';
import { collection, query, orderBy, limit, getDocs, getDoc, addDoc, Timestamp, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db, ensureAuthenticated } from '../firebase/config';
import { USE_SUPABASE, ensureSupabaseAuth } from '../supabase/config';
import { redeemPendingMergeClaim } from '../supabase/auth';
import * as sb from '../supabase/journal';
import { getOnboardingProfile, saveOnboardingProfile } from '../services/onboardingProfile';
import { shouldSeedPrompts } from './onboardingSeedGate';
import { isExpectedGateRejection } from '../data/trial';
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
  entries: FSEntry[]; parts: FSPart[]; mentions: FSMention[]; insights: FSInsight[];
  pipelineStatuses: Record<string, PipelineStatusRecord>;
  pipelineErrors: Record<string, string>;
  error: string | null;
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

  initialize: () => Promise<void>;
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
  /** Direct fetch for a detail route whose id is not in the cached top 20. */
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

export const useJournalStore = create<JournalState>((set, get) => ({
  uid: null, isAuthenticated: false, isLoading: true,
  entries: [], parts: [], mentions: [], insights: [],
  pipelineStatuses: {}, pipelineErrors: {}, entryIds: [],
  hasMoreEntries: false, isLoadingMore: false, entriesPageError: null,
  trialEntriesUsed: 0,
  subscriptionStatus: null,
  serverPrompts: [],
  pendingTranscriptions: [],
  error: null,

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
    locallyReadInsightIds.clear();
    set({
      uid: null,
      isAuthenticated: false,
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
      pendingTranscriptions: [],
      error: null,
    });
  },

  initialize: async () => {
    addAppBreadcrumb('auth', 'Journal store bootstrap started');
    try {
      set({ isLoading: true, error: null });
      const uid = USE_SUPABASE ? await ensureSupabaseAuth() : await ensureAuthenticated();
      set({ uid, isAuthenticated: true });
      addAppBreadcrumb('auth', USE_SUPABASE ? 'Supabase auth ready' : 'Firebase auth ready');
      // Finish a merge that did not complete at sign-in — a crash, a kill or a
      // dropped connection between switching sessions and redeeming leaves the claim
      // waiting. BEFORE loadAll, so a successful retry means this bootstrap already
      // shows the reclaimed journal instead of an empty one until the next launch.
      // Never throws; a failure just means the entries are still pending.
      if (USE_SUPABASE && (await redeemPendingMergeClaim())) {
        addAppBreadcrumb('auth', 'Pending account merge completed');
      }
      await get().loadAll();
      addAppBreadcrumb('journal', 'Journal data loaded');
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
      set({ error: String(e), isLoading: false });
    }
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
    try {
      const profile = await getOnboardingProfile();
      if (!shouldSeedPrompts({ useSupabase: USE_SUPABASE, entryCount: get().entries.length, profile })) return;
      await sb.seedPrompts(profile.firstPart, profile.focus);
      await saveOnboardingProfile({ ...profile, seededAt: Date.now() });
    } catch (e) {
      // Best-effort: client-templated prompts already cover the gap.
      Sentry.captureException(toError(e), { tags: { module: 'journal', flow: 'seedPrompts' } });
    }
  },

  addEntry: async (transcript, audioDuration, promptId, hooks) => {
    const { uid } = get();
    if (!uid) throw new Error('Not authenticated');
    const trimmed = transcript.trim();
    if (!trimmed) throw new Error('Cannot save an empty entry');
    // Capture the server-assigned id from whichever backend admits the entry. It
    // is the reconciliation key for the kill-safe guard below (both submit_entry
    // and Firestore addDoc return the new id).
    let entryId: string;
    if (USE_SUPABASE) {
      try {
        entryId = await withStoreTimeout(
          sb.submitEntry(trimmed, audioDuration, promptId, hooks?.clientKey, hooks?.subject),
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
        // bugs — only capture genuine save failures.
        if (!isExpectedGateRejection(e)) {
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
    if (!get().entries.some((e) => e.id === entryId)) {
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
    let entryId: string;
    try {
      entryId = await withStoreTimeout(
        sb.submitAudioEntry(storagePath, audioDuration, promptId, hooks?.subject),
        SUBMIT_TIMEOUT_MS,
        SUBMIT_TIMEOUT_MESSAGE,
      );
    } catch (e) {
      // Same gate-rejection handling as addEntry: a trial/quota rejection is
      // EXPECTED (the paywall handles it), not a bug worth a Sentry report.
      if (!isExpectedGateRejection(e)) {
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
    if (!get().entries.some((e) => e.id === entryId)) {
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
        set({
          entries: sbEntries.sort(sortByCreatedAtDesc),
          parts: sbParts, mentions: sbMentions, insights: sbInsights,
          trialEntriesUsed: prof.trialEntriesUsed,
          subscriptionStatus: prof.subscriptionStatus,
          serverPrompts: prompts,
          hasMoreEntries: hasMore,
          isLoadingMore: false, entriesPageError: null,
          isLoading: false, error: null,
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

      set({
        entries: entries.sort(sortByCreatedAtDesc), parts, mentions, insights,
        // The legacy Firestore path loads a single page and does not paginate.
        hasMoreEntries: false, isLoadingMore: false, entriesPageError: null,
        isLoading: false, error: null,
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
      set({ error: String(e), isLoading: false, isLoadingMore: false, entriesPageError: null });
    }
  },

  loadMoreEntries: async () => {
    // Supabase-only (the legacy Firestore path doesn't paginate). The UI gates
    // this on network state, so no offline guard is needed here.
    const { entries, isLoadingMore, hasMoreEntries } = get();
    if (!USE_SUPABASE || isLoadingMore || !hasMoreEntries) return;
    const cursor = nextCursor(entries);
    if (!cursor) return;
    set({ isLoadingMore: true, entriesPageError: null });
    try {
      const page = (await sb.loadMoreEntries(cursor, PAGE_SIZE)).map(toFSEntry);
      const current = get().entries;
      // A concurrent loadAll (e.g. pipeline completion) may have replaced the feed
      // while this page was in flight. If the tail cursor moved, our page was
      // fetched against a stale position — drop it rather than append onto a
      // different list (loadAll already reset isLoadingMore).
      if (nextCursor(current) !== cursor) {
        set({ isLoadingMore: false });
        return;
      }
      const merged = appendPage(current, page);
      set({
        entries: merged,
        // More remain only if a FULL page came back that actually added rows. The
        // precise created_at cursor means no re-fetched duplicates; appendPage
        // still dedups defensively, and requiring net-new rows guards termination.
        hasMoreEntries: merged.length > current.length && computeHasMore(page.length, PAGE_SIZE),
        isLoadingMore: false,
      });
    } catch (e) {
      Sentry.captureException(toError(e), {
        tags: { module: 'journal', operation: 'load_more', flow: 'feed' },
      });
      // Keep the loaded entries visible; the feed footer surfaces a retry.
      set({ isLoadingMore: false, entriesPageError: 'Could not load more entries.' });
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
      const gen = ++reqGen;
      void sb.loadPrompts(20)
        .then((prompts) => { if (!cancelled && gen === reqGen) set({ serverPrompts: prompts }); })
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
        if (pollTimer || cancelled || done) return;
        pollTimer = setInterval(() => void tick(), 4000);
      };
      const onErr = (_reason: string) => {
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
          if (cancelled) {
            u();
            return;
          }
          unsub = u;
          // Realtime only delivers future UPDATEs — seed the current status once,
          // but skip if a realtime update already landed (avoid a stale overwrite).
          try {
            const row = await sb.getEntryStatus(entryId);
            if (row && !cancelled && !gotRealtime) feed(row);
          } catch (e) {
            Sentry.captureException(toError(e), { tags: { flow: 'pipelineSeed', entryId } });
          }
        })
        .catch((err) => {
          Sentry.captureException(toError(err), { tags: { flow: 'pipelineListener', entryId } });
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
    // Read-only (no store mutation) — the caller applies a pick via renamePart.
    return sb.suggestPartNames(partId, limit);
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
    return sb.getUndoableMerge(primaryId);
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
    if (USE_SUPABASE) {
      try {
        const insight = await sb.loadInsight(insightId);
        if (!insight) return null;
        const mapped = toFSInsight(insight);
        set((state) => state.insights.some((item) => item.id === mapped.id)
          ? state
          : { insights: [...state.insights, mapped] });
        return mapped;
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadInsight', insightId } });
        return null;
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
      set((state) => state.insights.some((item) => item.id === insight.id)
        ? state
        : { insights: [...state.insights, insight] });
      return insight;
    } catch (e) {
      Sentry.captureException(toError(e), { tags: { flow: 'loadInsight', insightId } });
      return null;
    }
  },

  partById: (id: string) => {
    return get().parts.find((p) => p.id === id);
  },

  loadEntryParts: async (entryId: string) => {
    const { uid } = get();
    if (!uid) return [];
    if (USE_SUPABASE) {
      try {
        return await sb.loadEntryParts(entryId);
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadEntryParts', entryId } });
        return [];
      }
    }
    try {
      const snap = await getDocs(collection(db, 'users', uid, 'entries', entryId, 'parts'));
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
      return [];
    }
  },

  loadEntryPersons: async (entryId: string) => {
    const { uid } = get();
    if (!uid) return [];
    if (USE_SUPABASE) {
      try {
        return await sb.loadEntryPersons(entryId);
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadEntryPersons', entryId } });
        return [];
      }
    }
    try {
      const snap = await getDocs(collection(db, 'users', uid, 'entries', entryId, 'persons'));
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
      return [];
    }
  },

  loadPartAppearances: async (partId: string, limit?: number) => {
    const { uid } = get();
    if (!uid) return [];
    if (USE_SUPABASE) {
      try {
        return await sb.loadPartAppearances(partId, limit);
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadPartAppearances', partId } });
        return [];
      }
    }
    // Firestore has no efficient reverse entry_parts lookup (would scan every
    // entry's parts subcollection); appearances are a Supabase-only feature.
    return [];
  },

  loadPart: async (partId: string) => {
    const { uid } = get();
    if (!uid) return null;
    if (USE_SUPABASE) {
      try {
        const part = await sb.loadPart(partId);
        if (!part) return null;
        // Part.color is string | null (GOO-437); FSPart keeps `color?: string`.
        return { ...part, color: part.color ?? undefined };
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadPart', partId } });
        return null;
      }
    }
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'parts', partId));
      if (!snap.exists()) return null;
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
      return null;
    }
  },

  loadMentionAppearances: async (personId: string, limit?: number) => {
    const { uid } = get();
    if (!uid) return [];
    if (USE_SUPABASE) {
      try {
        return await sb.loadMentionAppearances(personId, limit);
      } catch (e) {
        Sentry.captureException(toError(e), { tags: { flow: 'loadMentionAppearances', personId } });
        return [];
      }
    }
    // No efficient reverse entry_persons lookup in Firestore — Supabase-only.
    return [];
  },

  loadRelatedParts: async (personId: string) => {
    const { uid } = get();
    if (!uid || !USE_SUPABASE) return [];
    try {
      return await sb.loadRelatedParts(personId);
    } catch (e) {
      Sentry.captureException(toError(e), { tags: { flow: 'loadRelatedParts', personId } });
      return [];
    }
  },

  loadMention: async (personId: string) => {
    const { uid } = get();
    if (!uid) return null;
    if (USE_SUPABASE) {
      try {
        const m = await sb.loadMention(personId);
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
        return null;
      }
    }
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'persons', personId));
      if (!snap.exists()) return null;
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
      return null;
    }
  },
}));
