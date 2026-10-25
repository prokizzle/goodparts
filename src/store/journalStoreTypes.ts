import type { ReportedAudioRoute } from '../services/entryResidency';
import type { EntryLetter } from '../data/model';
import type { LivedTake } from '../data/entryProvenance';
import type { ReflectSubjectRef } from '../data/reflectSubject';
import type { UnsentLetterAddressee } from '../services/unsentLetterAddressee';
import type { PendingTranscription } from './pendingTranscriptions';
import type { SessionIdentity } from './sessionScope';
import type * as sb from '../supabase/journal';
import type { AnonymousDataWarning } from '../services/anonymousDataGuard';
import type { ObservableClaimFailure } from '../services/mergeClaimOutcome';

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
   */
  subject?: ReflectSubjectRef | null;
  /**
   * Who the take is addressed to when it is an unsent letter (GOO-786), from the transcription
   * job.
   */
  addressee?: UnsentLetterAddressee | null;
  /**
   * How the phone transcribed the take (GOO-596). Reported after the submit returns the entry id,
   * as a second write that never fails the save; lost, the route reads as unknown.
   */
  audioRoute?: ReportedAudioRoute | null;
  /**
   * The account the entry belongs to, sent to the server so it refuses the submit if the
   * request arrives under a different session (GOO-557). A transcription job supplies the uid
   * it was stamped with when recorded; that is the one that must be named, because the drain
   * can reach this save after an account switch, when the live uid is already someone else's.
   * Omitted, the action names the uid it started under.
   */
  expectedUid?: string | null;
  /**
   * The anonymous account a proven merge moved this take from (GOO-526). Its collection grant
   * covers this one save, as it did at the drain's gate (GOO-918).
   */
  consentMergedFrom?: string;
}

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
  /** Entries the model cited for this insight. */
  evidence: import('../data/model').InsightEvidenceEntry[];
  parts: import('../data/model').InsightPartReference[];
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

export interface FSEntry {
  id: string; transcript: string;
  status: string; title?: string; partsCount?: number;
  parts?: Array<{ name: string; roleCategory: string }>;
  /** `reflection` (GOO-763) is written by post-enrichment after status reaches 'enriched'. */
  analysis?: { mood?: { primary?: string }; themes?: string[]; summary?: string; reflection?: string };
  createdAt?: Date;
  /** Raw DB created_at string — the pagination cursor (see nextCursor). */
  createdAtIso?: string;
  updatedAt?: Date;
  analysisError?: string;
  /** Set only for an unsent letter (GOO-787). */
  letter?: EntryLetter;
  /** The part, person, entry or insight the entry is about, set only when it names one. Home
   *  retires the day's card about a part or person answered today (GOO-910). */
  subject?: ReflectSubjectRef;
  /** `entries.source` and `occurred_at` (GOO-620), for the Insights tab's progress (GOO-1007). */
  source?: string;
  occurredAt?: Date;
  /** `entries.deleting_at`, a kept delete's stamp: the entry screen offers the delete again (GOO-1040). */
  deletingAt?: Date;
  /** The keys a take was admitted under; a confirmed delete links held takes by them (GOO-1040). */
  clientSubmitKey?: string;
  audioObjectKey?: string;
}

export interface JournalState {
  uid: string | null; isAuthenticated: boolean; isLoading: boolean;
  isAnonymous: boolean;
  /** True when a new permanent identity should alias the prior anonymous PostHog ID, including
   * bootstrap. Consumed by PostHog identity sync.
   */
  posthogAliasPrevious: boolean;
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
  /**
   * Set when the last bootstraps in a row each reached their deadline with requests sent to
   * Supabase and no response back (GOO-1160): home then says the network is the problem.
   */
  supabaseUnreachable: boolean;
  /** Feed pagination: whether another page likely exists, whether a page is in
   *  flight, and the last page-load error (entries stay visible on error). */
  hasMoreEntries: boolean;
  /**
   * The newest lived takes as the server lists them, apart from the feed (GOO-784, GOO-621): an
   * import can fill the feed page, so the streak and the first-session hook read takes from here
   * too. Null before a load, or when the read failed: the page is all there is.
   */
  livedTakes: LivedTake[] | null;
  isLoadingMore: boolean;
  entriesPageError: string | null;
  entryIds: string[];
  /**
   * Entries entry detail read by id because the feed has not paged them in (GOO-1047), keyed by
   * id. Apart from `entries`, so the feed's order and paging cursor never see them.
   */
  detachedEntries: Record<string, FSEntry>;
  /**
   * Free-trial entries used (server counter); gates recording before the paywall. Null until a
   * profile read has answered for this account: a failed read on a cold start used to leave the
   * initial 0 standing, which read as "no free takes used" (GOO-547).
   */
  trialEntriesUsed: number | null;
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
   * Entries this account is deleting right now (GOO-1040). The detail screen disables its menu from
   * this rather than its own state, which ends when the screen does: reopening an entry mid-delete
   * must not offer Delete again.
   */
  entryDeletesInFlight: string[];
  /**
   * One-shot notice for a deferred merge claim that came back spent, published by the merge retry
   * once nothing it is still doing could contradict it (services/mergeClaimRetry.ts).
   */
  pendingMergeFailureNotice: (AnonymousDataWarning & { reason: ObservableClaimFailure }) | null;
  pendingMergeFailureNoticeQueue: Array<AnonymousDataWarning & { reason: ObservableClaimFailure }>;

  initialize: (callbacks?: { onAnonymousClaimed?: (uid: string) => void | Promise<void> }) => Promise<void>;
  startFresh: () => Promise<void>;
  reset: () => void;
  maybeSeedOnboardingPrompts: () => Promise<void>;
  addEntry: (
    transcript: string,
    duration?: number,
    promptId?: string | null,
    hooks?: EntrySubmitOptions,
  ) => Promise<string>;
  submitAudioEntry: (
    storagePath: string,
    audioDuration?: number,
    promptId?: string | null,
    hooks?: EntrySubmitOptions,
  ) => Promise<string>;
  clearPendingTranscriptions: () => void;
  addPendingTranscription: (pending: PendingTranscription) => void;
  failPendingTranscription: (jobId: string, error: string) => void;
  markOfflineTranscription: (jobId: string) => void;
  markPausedTranscription: (jobId: string) => void;
  resolvePendingTranscription: (jobId: string) => void;
  /** Optional bootstrap guard prevents expired attempts from applying late data/errors. */
  loadAll: (isCurrent?: () => boolean) => Promise<void>;
  retryPendingMerge: () => Promise<void>;
  dismissPendingMergeFailureNotice: () => void;
  clearAccountScopedState: () => void;
  sessionIdentity: () => SessionIdentity;
  markAccountDataChanged: () => void;
  syncAuthSession: (sessionUserId: string | null, event: string, sessionIsAnonymous?: boolean, preserveLoading?: boolean) => void;
  watchAuthSession: () => () => void;
  loadMoreEntries: () => Promise<void>;
  watchPipeline: (entryId: string) => () => void;
  /** Live `entries.reflection` for an entry that finished recently, until `untilMs` (GOO-763). */
  watchReflection: (entryId: string, untilMs: number) => () => void;
  subscribeServerPrompts: () => () => void;
  retryEntry: (entryId: string) => Promise<void>;
  /**
   * Deletes one entry everywhere and checks it is gone (GOO-1040). Resolves with the flow's result,
   * refusals included; rejects only on an unexpected failure. Supabase only.
   */
  deleteEntry: (
    entryId: string,
    options: {
      liveStatus: string;
      expectedUid?: string | null;
      /** A collection withdrawal stands, so a received or transcribing take is parked (entryDeleteParked). */
      collectionWithdrawn?: boolean;
      /** The entry carries a delete stamp a kept delete left (entries.deleting_at). */
      deleteStamped?: boolean;
      /** The entry's submit keys, which link a held take to it (entryDeleteTakeLink). */
      entryKeys?: import('../services/entryDeleteTakeLink').EntryTakeKeys;
    },
  ) => Promise<import('../services/entryDeleteFlow').EntryDeleteResult>;
  renamePart: (partId: string, name: string) => Promise<sb.RenamePartResult>;
  suggestPartNames: (partId: string, limit?: number) => Promise<sb.PartNameSuggestions>;
  /**
   * `expectedUid`: the account the delete was offered to; another session refuses before sending.
   * `reload: false` skips the reload after it, for a batch that reloads once (libraryDelete).
   */
  deletePart: (partId: string, expectedUid?: string | null, options?: { reload?: boolean }) => Promise<void>;
  mergeParts: (primaryId: string, secondaryId: string, name?: string | null, expectedUid?: string | null) => Promise<void>;
  renamePerson: (personId: string, name: string) => Promise<sb.RenamePersonResult>;
  updatePersonRelationship: (personId: string, relationship: string | null) => Promise<void>;
  mergePersons: (primaryId: string, secondaryId: string, expectedUid?: string | null) => Promise<void>;
  /**
   * Deletes a person and their links to entries (GOO-1041), as the account `expectedUid` names.
   * Rejects with PersonDeleteUnavailableError while the database has no delete_person. Supabase only.
   * `reload: false` skips the reload after it, as for deletePart.
   */
  deletePerson: (personId: string, expectedUid?: string | null, options?: { reload?: boolean }) => Promise<void>;
  getUndoableMerge: (primaryId: string) => Promise<sb.UndoableMerge | null>;
  undoMerge: (mergeId: string) => Promise<void>;
  resolvePrompt: (promptId: string, status: 'answered' | 'dismissed', expectedUid?: string | null) => Promise<void>;
  retireServerPrompt: (promptId: string) => void;
  markInsightRead: (insightId: string) => void;
  loadInsight: (insightId: string) => Promise<FSInsight | null>;
  /**
   * One entry by id, for entry detail when the feed does not hold it (GOO-1047). Held in
   * `detachedEntries`; null when it is gone or another account's. A failed read rejects.
   */
  loadEntry: (entryId: string) => Promise<FSEntry | null>;
  partById: (id: string) => FSPart | undefined;
  loadEntryParts: (
    entryId: string,
  ) => Promise<
    Array<{ partId: string; name: string; roleCategory: string; quote: string | null; sentiment: number | null }>
  >;
  loadEntryPersons: (
    entryId: string,
  ) => Promise<Array<{ personId: string | null; name: string; context: string | null }>>;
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
      source?: string;
      occurredAt?: string;
    }>
  >;
  loadPart: (partId: string) => Promise<FSPart | null>;
  loadMentionAppearances: (
    personId: string,
    limit?: number,
  ) => Promise<Array<{ entryId: string; context: string | null; createdAt: string | null }>>;
  loadMention: (personId: string) => Promise<FSMention | null>;
  loadRelatedParts: (personId: string) => Promise<sb.RelatedPart[]>;
}
