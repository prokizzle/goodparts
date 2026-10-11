import { create } from 'zustand';
import { AppState } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from '../services/sentry';
import { collection, query, orderBy, limit, getDocs, getDoc, doc, updateDoc, Timestamp } from 'firebase/firestore';
import { abandonFirebaseAuth, auth, db, ensureAuthenticated } from '../firebase/config';
import { USE_SUPABASE, abandonSupabaseBootstrap, ensureSupabaseAuth, startFreshSession, supabase } from '../supabase/config';
import { isNativeSignInActive, redeemPendingMergeClaim } from '../supabase/auth';
import { ensureBoundOnLaunch } from '../supabase/ensureBoundOnLaunch';
import { startOwedBoundSessionRefresh } from '../supabase/sessionBind';
import * as sb from '../supabase/journal';
import { getOnboardingProfile, saveOnboardingProfile } from '../services/onboardingProfile';
import { shouldSeedPrompts } from './onboardingSeedGate';
import { deferSeedUntilGranted } from './seedGrantGate';
import { collectionGrantStatus, requireCollectionGrant } from '../services/collectionGrant';
import { knownLivedTakes } from '../data/entryProvenance';
import { toError } from '../utils/errors';
import { dateFromTimestamp, sortByCreatedAtDesc } from './dateHelpers';
import { nextCursor, appendPage, computeHasMore } from './entriesPagination';
import {
  add as addPending,
  fail as failPending,
  markOffline as markOfflinePending,
  markPaused as markPausedPending,
  resolve as resolvePending,
} from './pendingTranscriptions';
import { pendingTranscriptionsAfterSessionChange } from './pendingTranscriptionSession';
import { captureSession, expectedUidForSession } from './sessionScope';
import { entryDeleteStoreEffect, withoutDeletedEntry } from './entryDeleteUpdate';
import { startEntryDeleteSweep } from '../services/entryDeleteSweepRuntime';
import { flushOwedEntryDeleteCancels } from '../services/entryDeleteOwedCancels';
import { authSessionTransition } from './authSessionSync';
import { isStaleBootstrapAfterAuthRead } from './bootstrapSessionCheck';
import { createLoadSequencer } from './loadSequence';
import { journalLoadSuccessUpdate } from './journalLoadUpdate';
import { createMergeClaimRetry } from '../services/mergeClaimRetry';
import {
  handsOverBeforeLoad,
  provesMergeCommitted,
  type ObservableClaimFailure,
  type PendingClaimOutcome,
} from '../services/mergeClaimOutcome';
import { mergeClaimFailureWarning } from '../services/anonymousDataGuard';
import {
  finalizeSubmittedEntry,
  placeholderLetter,
  submitEntryWithTimeout,
  submitFirebaseTextEntry,
  supabaseSubmitOptions,
} from './entrySubmitFlow';
import {
  BOOTSTRAP_TIMEOUT_MS,
  loadForCurrentSession,
  loadForCurrentSessionWithMonitoring,
  locallyReadInsightIds,
  MAX_RELOAD,
  PAGE_SIZE,
  RELOAD_TIMEOUT_MS,
  sessionUnreadableFrom,
  withStoreTimeout,
} from './journalStoreHelpers';
import {
  mapFirestoreEntries,
  mapFirestoreEntryParts,
  mapFirestoreEntryPersons,
  mapFirestoreInsights,
  mapFirestoreMentions,
  mapFirestoreMention,
  mapFirestoreParts,
  mapFirestorePart,
  mapSupabaseMention,
  mapSupabasePart,
  toFSEntry,
  toFSInsight,
} from './journalStoreMappers';
import { withDetachedEntry, withDetachedReflection } from './detachedEntries';
import type {
  EntrySubmitOptions,
  FSEntry,
  FSInsight,
  FSMention,
  FSPart,
  JournalState,
  PipelineStatusRecord,
} from './journalStoreTypes';
import { createPipelineWatcher } from './pipelineWatcher';
import { createReflectionWatcher } from './reflectionWatcher';
import { withEntryReflection } from './entryReflection';
import { loadSupabaseJournalSnapshot } from './supabaseJournalSnapshot';
import { resetRecallClock } from '../services/recallAskClock';
import { pendingTakeStatusForDelete } from '../services/entryDeletePlan';

export type {
  EntrySubmitOptions,
  FSInsight,
  FSMention,
  FSPart,
  PipelineStatusRecord,
} from './journalStoreTypes';
export type { PendingTranscription } from './pendingTranscriptions';

/**
 * Orders overlapping `loadAll` calls: a load writes only if no load that started after it already
 * has, so a refresh that started before a merge committed cannot take the reclaimed journal back
 * off the screen (GOO-523). Module-level for the same reason as the set above: it must not
 * trigger renders, and only loadAll reads it.
 */
const loads = createLoadSequencer();
let bootstrapGeneration = 0;

/**
 * Starts the bind refresh owed (GOO-855) once the launch bind has settled, unless a native sign-in
 * is running then (it stays owed for that sign-in's own bootstrap). Never throws.
 */
async function startOwedRefreshAfter(launchBind: Promise<unknown> | null): Promise<void> {
  try {
    await launchBind;
  } catch {
    // ensureBoundOnLaunch never throws; if it ever did, the owed refresh still starts.
  }
  startOwedBoundSessionRefresh(isNativeSignInActive);
}

/**
 * Counts loadMoreEntries requests, so a page that is dropped clears the footer spinner only while
 * no newer page request owns it (GOO-523).
 */
let loadMoreGeneration = 0;

/**
 * Re-reads an entry entry detail holds by id, after the feed reload a settled pipeline or a retry
 * triggers, which cannot reach it (GOO-1047). Best effort: loadEntry already reported a failure,
 * and the screen keeps what it showed.
 */
async function refreshDetachedEntry(get: () => JournalState, entryId: string): Promise<void> {
  if (!get().detachedEntries[entryId]) return;
  try {
    await get().loadEntry(entryId);
  } catch {
    // Reported by loadEntry's monitoring; nothing for the caller to do.
  }
}

/**
 * The reload after owed delete cancels went through (GOO-1040): the journal, and each cancelled
 * entry held outside the feed, which loadAll never reaches, so its cleared stamp shows (GOO-1053).
 */
function reloadAfterEntryDeleteCancels(get: () => JournalState, cancelledEntryIds: readonly string[]): void {
  void get().loadAll();
  for (const entryId of cancelledEntryIds) void refreshDetachedEntry(get, entryId);
}

export const useJournalStore = create<JournalState>((set, get) => ({
  uid: null, isAuthenticated: false, isLoading: true, isAnonymous: false, posthogAliasPrevious: false,
  loadsApplied: 0,
  sessionEpoch: 0,
  accountDataGeneration: 0,
  entries: [], parts: [], mentions: [], insights: [],
  pipelineStatuses: {}, pipelineErrors: {}, entryIds: [], detachedEntries: {},
  hasMoreEntries: false, isLoadingMore: false, entriesPageError: null, livedTakes: null,
  trialEntriesUsed: null,
  subscriptionStatus: null,
  serverPrompts: [],
  pendingTranscriptions: [],
  entryDeletesInFlight: [],
  pendingMergeFailureNotice: null,
  pendingMergeFailureNoticeQueue: [],
  error: null,
  sessionUnreadable: null,

  // Everything in the store that belongs to ONE account. `reset()` clears it at sign-out and
  // `initialize()` clears it when it finds a different uid than the store held — the two must
  // agree on what "account-scoped" means, so they share one definition rather than two lists
  // that drift (GOO-556).
  clearAccountScopedState: () => {
    locallyReadInsightIds.clear();
    // The recall cooldown's last ask belongs to the account that asked (GOO-788).
    resetRecallClock();
    set({
      entries: [],
      parts: [],
      mentions: [],
      insights: [],
      pipelineStatuses: {},
      pipelineErrors: {},
      entryIds: [],
      detachedEntries: {},
      hasMoreEntries: false,
      isLoadingMore: false,
      entriesPageError: null,
      livedTakes: null,
      trialEntriesUsed: null,
      subscriptionStatus: null,
      serverPrompts: [],
      pendingTranscriptions: pendingTranscriptionsAfterSessionChange(get().pendingTranscriptions),
      entryDeletesInFlight: [],
      pendingMergeFailureNotice: null,
      pendingMergeFailureNoticeQueue: [],
      error: null,
      // The mark is per account, not per store lifetime: a count carried over from the
      // previous account would say "a load has landed" while the new account's entries are
      // still empty, which is exactly the empty-store read it exists to prevent (GOO-556).
      loadsApplied: 0,
    });
  },

  sessionIdentity: () => ({ uid: get().uid, epoch: get().sessionEpoch }),

  markAccountDataChanged: () => set({ accountDataGeneration: get().accountDataGeneration + 1 }),

  syncAuthSession: (sessionUserId, event, sessionIsAnonymous = false, preserveLoading = false) => {
    const transition = authSessionTransition(get().uid, sessionUserId, event, get().isAnonymous, sessionIsAnonymous);
    if (transition.kind === 'none') return;
    if (transition.kind === 'update-anonymous') {
      set({ isAnonymous: transition.isAnonymous, posthogAliasPrevious: false });
      return;
    }
    // Every transition advances the epoch, so a scope captured before it can never read as
    // current again — including after A -> B -> A, where the uid alone would match.
    const sessionEpoch = get().sessionEpoch + 1;
    if (transition.kind === 'signed-out') {
      get().clearAccountScopedState();
      set({ uid: null, isAuthenticated: false, isLoading: false, sessionEpoch, isAnonymous: false, posthogAliasPrevious: false });
      return;
    }
    if (transition.clear) get().clearAccountScopedState();
    // Keep initialize's loading state across its own account swap. Setting false here paints
    // the cleared journal before that bootstrap starts the new account's load. Subscription
    // swaps still clear the flag: the previous account's load will drop its own
    // `isLoading: false`, and nothing else would clear a spinner those callers do not own.
    set({
      uid: transition.uid,
      isAuthenticated: true,
      isAnonymous: transition.isAnonymous,
      posthogAliasPrevious: transition.aliasPrevious,
      sessionEpoch,
      ...(transition.clear && !preserveLoading ? { isLoading: false } : {}),
    });
  },

  watchAuthSession: () => {
    if (!USE_SUPABASE) return () => {};
    // The callback must stay synchronous and must not call back into supabase: auth-js awaits
    // subscribers while it holds its session lock, so an awaited supabase call from here would
    // deadlock the very sign-in that fired it. It only moves store state.
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      get().syncAuthSession(session?.user?.id ?? null, event, session?.user?.is_anonymous === true);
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
      isAnonymous: false,
      posthogAliasPrevious: false,
      sessionEpoch: get().sessionEpoch + 1,
      // Cleared here because a load in flight at sign-out no longer clears it: that load's
      // writes are now dropped by its session scope (GOO-556), including the `isLoading:
      // false` it used to carry, which would otherwise strand the spinner until the next
      // sign-in.
      isLoading: false,
    });
  },

  initialize: async (callbacks = {}) => {
    addAppBreadcrumb('auth', 'Journal store bootstrap started');
    const generation = ++bootstrapGeneration;
    let active = true;
    const isCurrent = () => active && generation === bootstrapGeneration;
    let failureSession = captureSession(() => get().sessionIdentity());
    const bootstrap = async () => {
      // No pre-clear needed on the Supabase path: `syncAuthSession` already adopted and cleared
      // at the swap, before the sign-in call that switched accounts returned — so by the time
      // this runs, a failed auth read below leaves the NEW account's empty store, never the
      // previous account's rows.
      set({ isLoading: true, error: null, sessionUnreadable: null });
      const epochBeforeAuth = get().sessionEpoch;
      const uidBeforeAuth = get().uid;
      const uid = USE_SUPABASE ? await ensureSupabaseAuth() : await ensureAuthenticated();
      if (!isCurrent()) return;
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
          void get().initialize(callbacks);
          return;
        }
      } else if (get().uid !== null && get().uid !== uid) {
        // The Firestore path has no auth subscription; adopt the resolved Firebase identity
        // here, including anonymity so PostHog can alias only a proven anonymous session.
        get().syncAuthSession(uid, 'SIGNED_IN', auth?.currentUser?.isAnonymous === true, true);
      } else if (!USE_SUPABASE) {
        get().syncAuthSession(uid, 'SIGNED_IN', auth?.currentUser?.isAnonymous === true, true);
      }
      set({ uid, isAuthenticated: true });
      addAppBreadcrumb('auth', USE_SUPABASE ? 'Supabase auth ready' : 'Firebase auth ready');
      // Bind an anonymous session no sign-in bound (GOO-855). Not awaited, never throws, at most
      // once per session per launch; the rules live in services/sessionBindLaunch.ts. A concurrent
      // bootstrap on the same session gets the bind already in flight, so whichever bootstrap
      // finishes waits for it. Kept so the refresh it may owe starts only after this bootstrap's
      // own reads (see below).
      const launchBind = USE_SUPABASE ? ensureBoundOnLaunch() : null;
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
      failureSession = bootstrapSession;
      const scheduleClaimRetry = (
        outcome: PendingClaimOutcome,
        targetUid: string,
        loadLanded: boolean,
        onAnonymousClaimed?: (uid: string) => void | Promise<void>,
      ) => {
        if (onAnonymousClaimed) mergeClaimRetry.scheduleAfter(outcome, targetUid, loadLanded, onAnonymousClaimed);
        else mergeClaimRetry.scheduleAfter(outcome, targetUid, loadLanded);
      };
      let claim: PendingClaimOutcome | null = null;
      let claimCallbackHandled = false;
      if (USE_SUPABASE) {
        claim = await redeemPendingMergeClaim(() => isCurrent() && bootstrapSession.isCurrent(), uid, 'bootstrap');
        if (!isCurrent()) {
          // The deadline (or a newer bootstrap) landed while the redemption was in flight. This
          // bootstrap writes nothing from here on, but the redemption may still have COMMITTED —
          // the rows moved into this account — and every guard below returns early, so without a
          // hand-over nothing reloads them and a spent claim's notice is never published: the
          // journal stays hidden until some unrelated foreground or reconnect trigger fires.
          //
          // loadLanded is false because this bootstrap never reached loadAll, so the reload is
          // still owed. Scoped to the session that was redeemed for: an outcome belonging to an
          // account that is already gone must not schedule work against whichever account is live
          // now (GOO-556). scheduleAfter itself ignores outcomes that need neither a reload nor a
          // notice, so an aborted redeem costs nothing here.
          if (bootstrapSession.isCurrent()) {
            scheduleClaimRetry(claim, uid, false, callbacks.onAnonymousClaimed);
          }
          return;
        }
        if (provesMergeCommitted(claim)) {
          addAppBreadcrumb('auth', 'Pending account merge completed');
          if (bootstrapSession.isCurrent()) {
            try {
              await callbacks.onAnonymousClaimed?.(uid);
            } catch {
              // Purchase sync is best-effort; it must not prevent the reclaimed journal loading.
            } finally {
              claimCallbackHandled = true;
            }
          }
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
        void get().initialize(callbacks);
        return;
      }
      // Registered before the load as well as after it, for an outcome that cannot wait for the load
      // (handsOverBeforeLoad). loadAll has no deadline, so if it never settles the hand-over below
      // never runs. A claim this bootstrap already consumed would leave its rows hidden with nothing
      // left to retry: the follow-up this schedules reloads under a deadline, and the load sequencer
      // keeps the two loads from overwriting each other; the hand-over after the load settles or
      // keeps the debt (GOO-523). A spent claim's notice is not lost with such a load either:
      // not_anonymous shows from this hand-over, and claim_not_found is owed with the debt (GOO-524).
      if (claim && handsOverBeforeLoad(claim)) {
        scheduleClaimRetry(claim, uid, false,
          claimCallbackHandled ? undefined : callbacks.onAnonymousClaimed);
      }
      await get().loadAll(isCurrent);
      if (!isCurrent()) return;
      // And after the load. If the session moved while it was in flight, loadAll dropped its
      // writes without setting `error`, so the seed gate below would read an empty store as a
      // brand-new user and seed the new session while its journal was never loaded (GOO-556).
      if (!bootstrapSession.isCurrent()) {
        addAppBreadcrumb('auth', 'Bootstrap restarted after a session change during load');
        void get().initialize(callbacks);
        return;
      }
      // Rows can arrive in this account under the same uid: the sign-in before this bootstrap
      // redeemed its merge claim after swapping sessions, or this bootstrap redeemed a deferred
      // one. Detail screens that refetched at the swap hold answers from before the rows moved.
      get().markAccountDataChanged();
      addAppBreadcrumb('journal', 'Journal data loaded');
      // GOO-855: the refresh a sign-in or the launch bind owes starts only now, unawaited, once
      // this bootstrap's auth read, claim redemption and load are done (and the launch bind has
      // settled), and only if no native sign-in is running by then. A refresh that hangs holds
      // auth-js's session lock, and none of those reads, nor a sign-in's, has a way past it; see
      // sessionBind.ts.
      if (USE_SUPABASE) void startOwedRefreshAfter(launchBind);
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
      if (claim) scheduleClaimRetry(claim, uid, !get().error,
        claimCallbackHandled ? undefined : callbacks.onAnonymousClaimed);
      // Fire-and-forget after data loads (entry count is known): a brand-new user
      // gets backend-personalized prompts. Best-effort — must not block or fail
      // bootstrap; client-templated prompts already cover the gap. Gate on a
      // SUCCESSFUL load: loadAll swallows its errors (sets `error`, leaves
      // `entries` empty), so seeding off a failed load would read a stale empty
      // entries array and spuriously seed a returning user.
      if (!get().error) void get().maybeSeedOnboardingPrompts();
    };
    try {
      await withStoreTimeout(bootstrap(), BOOTSTRAP_TIMEOUT_MS, 'Loading your journal timed out. Please try again.');
    } catch (e) {
      // Release the auth attempt this bootstrap was waiting on, whatever failed it (GOO-529).
      // `withStoreTimeout` cannot cancel the work it wraps, so on a deadline the auth call is
      // still running and still owns its single-flight slot. Without this, the Retry the user
      // is about to be offered re-joins that same dead promise and times out again, forever.
      // It also revokes the abandoned attempt's permission to sign in, so it cannot mint an
      // anonymous account the store would then adopt from `onAuthStateChange`.
      //
      // Unconditional rather than timeout-only: a bootstrap that failed for any reason has
      // stopped waiting, and both helpers are no-ops when nothing is in flight.
      if (USE_SUPABASE) abandonSupabaseBootstrap();
      else abandonFirebaseAuth();
      if (!isCurrent()) return;
      if (!failureSession.isCurrent()) {
        void get().initialize(callbacks);
        return;
      }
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
    } finally {
      active = false;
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
    // bootstrap, but only the Supabase path with a brand-new user (no lived take; an import
    // does not count, decision 017) can ever seed, so skip the disk read on the Firebase path / for returning users.
    if (!USE_SUPABASE || knownLivedTakes(get().entries, get().livedTakes).length > 0) return;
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
      if (!shouldSeedPrompts({ useSupabase: USE_SUPABASE, entries: get().entries, profile, uid: get().uid })) return;
      // The seed sends a self-reported focus and first part, so it waits for the collection grant
      // (GOO-918). Missing or unknown, nothing is sent or stamped, and the next grant that lands
      // runs this whole seed again; its stamp keeps it to once per account.
      const grant = await collectionGrantStatus(session.uid);
      if (!session.isCurrent()) return;
      if (grant !== 'granted') {
        deferSeedUntilGranted(() => get().maybeSeedOnboardingPrompts());
        return;
      }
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
    // GOO-918: nothing is sent, on either backend, without the collection grant of the account the
    // entry belongs to (or, for a take a proven merge re-owned, of the account that recorded it).
    await requireCollectionGrant(hooks?.expectedUid ?? uid, { mergedFrom: hooks?.consentMergedFrom });
    const submitDeps = {
      uid,
      session,
      loadAll: () => get().loadAll(),
      getEntries: () => get().entries,
      setEntries: (updater: (entries: FSEntry[]) => FSEntry[]) => set((s) => ({ entries: updater(s.entries) })),
    };
    const entryId = USE_SUPABASE
      ? await submitEntryWithTimeout({
        flowTag: 'submitEntry',
        submit: () => sb.submitEntry(
          trimmed,
          audioDuration,
          promptId,
          hooks?.clientKey,
          hooks?.subject,
          hooks?.expectedUid ?? uid,
          supabaseSubmitOptions(hooks),
        ),
      })
      : await submitFirebaseTextEntry(uid, trimmed, audioDuration, promptId);
    return finalizeSubmittedEntry(submitDeps, entryId, hooks, {
      transcript: trimmed,
      status: 'received',
      letter: placeholderLetter(hooks?.addressee, USE_SUPABASE),
    });
  },

  submitAudioEntry: async (storagePath, audioDuration, promptId, hooks) => {
    const { uid } = get();
    if (!uid) throw new Error('Not authenticated');
    if (!USE_SUPABASE) throw new Error('Audio-first entries require the Supabase backend');
    const session = captureSession(() => get().sessionIdentity());
    const submitDeps = {
      uid,
      session,
      loadAll: () => get().loadAll(),
      getEntries: () => get().entries,
      setEntries: (updater: (entries: FSEntry[]) => FSEntry[]) => set((s) => ({ entries: updater(s.entries) })),
    };
    const entryId = await submitEntryWithTimeout({
      flowTag: 'submitAudioEntry',
      submit: () => sb.submitAudioEntry(
        storagePath,
        audioDuration,
        promptId,
        hooks?.subject,
        hooks?.expectedUid ?? uid,
        supabaseSubmitOptions(hooks),
      ),
    });
    // Deliberately NOT calling get().watchPipeline(entryId) here — live tracking is owned by
    // `usePipelineJobs`'s ref-counted acquire/release once the row lands via loadAll() below.
    return finalizeSubmittedEntry(submitDeps, entryId, hooks, {
      transcript: '',
      status: 'transcribing',
      letter: placeholderLetter(hooks?.addressee, true),
    });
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
  markPausedTranscription: (jobId) =>
    set((s) => ({ pendingTranscriptions: markPausedPending(s.pendingTranscriptions, jobId) })),
  resolvePendingTranscription: (jobId) =>
    set((s) => ({ pendingTranscriptions: resolvePending(s.pendingTranscriptions, jobId) })),

  loadAll: async (isCurrent = () => true) => {
    const { uid } = get();
    if (!uid) return;
    // Captured before the fetches start, checked before each write: six requests fan out
    // below and the store is written when they resolve, so a sign-out or an account switch
    // in between would otherwise land the old session's rows under the new one (GOO-556).
    const session = captureSession(() => get().sessionIdentity());
    // A single-entry delete this account could not finish clearing (session switch, failed cancel)
    // left its stamp; this account is current again, so send the cancel now (GOO-1040). Best effort.
    // A cancel that went through commits after this load's fetches read the journal (it clears the
    // stamp, may fail a parked take), so one more load follows, as deleteEntry's does. It cannot
    // loop: that load's flush finds nothing owed, or only cancels that fail.
    if (USE_SUPABASE) {
      void flushOwedEntryDeleteCancels(
        uid,
        (entryId, stamp) => sb.cancelEntryDelete(entryId, uid, stamp),
        (error) => Sentry.captureException(error, { tags: { flow: 'entryDelete' } }),
      ).then((cancelled) => {
        if (cancelled.length > 0 && session.isCurrent()) reloadAfterEntryDeleteCancels(get, cancelled);
      });
    }
    // Taken before any await, so the order is the order the loads started in (GOO-523).
    const ticket = loads.begin();
    try {
      set({ isLoading: true });

      if (USE_SUPABASE) {
        // Reload at least as many entries as are currently loaded, so a refresh
        // after the user has scrolled (loadMoreEntries) doesn't snap the feed
        // back to the first page and discard the pages they paged in.
        const reloadLimit = Math.min(Math.max(PAGE_SIZE, get().entries.length), MAX_RELOAD);
        const snapshot = await loadSupabaseJournalSnapshot(
          reloadLimit,
          () => ({ trialEntriesUsed: get().trialEntriesUsed, subscriptionStatus: get().subscriptionStatus }),
          () => get().serverPrompts,
        );
        if (!isCurrent()) return;
        // More pages remain iff the probe row came back; trim it before mapping.
        const hasMore = snapshot.entries.length > reloadLimit;
        const reloaded = hasMore ? snapshot.entries.slice(0, reloadLimit) : snapshot.entries;
        // toFSEntry carries per-entry parts (loadEntries embeds their roles) so
        // the role filter pills actually match entries (GOO-311).
        const sbEntries: FSEntry[] = reloaded.map(toFSEntry);
        const sbParts: FSPart[] = snapshot.parts.map(mapSupabasePart);
        const sbMentions: FSMention[] = snapshot.mentions.map(mapSupabaseMention);
        // OR in toFSInsight, never assignment: a read this session outranks a server row
        // fetched before the write landed. Monotonic, so it can only agree with server.
        const sbInsights: FSInsight[] = snapshot.insights.map(toFSInsight);
        // A load that a newer one has already overtaken still clears the spinner, as before, but
        // writes no data: what it fetched is older than what is on screen. One that started before
        // a newer load FAILED writes its data but leaves that error standing (GOO-523; see
        // loadSequence.ts).
        let applied = false;
        session.write(() => {
          const write = loads.claimSuccess(ticket);
          if (write === 'skip') {
            set({ isLoading: false });
            return;
          }
          applied = true;
          set(journalLoadSuccessUpdate({
            entries: sbEntries.sort(sortByCreatedAtDesc),
            parts: sbParts,
            mentions: sbMentions,
            insights: sbInsights,
            hasMoreEntries: hasMore,
            livedTakes: snapshot.livedTakes,
            account: {
              trialEntriesUsed: snapshot.profile.trialEntriesUsed,
              subscriptionStatus: snapshot.profile.subscriptionStatus,
              serverPrompts: snapshot.prompts,
            },
          }, write, get().loadsApplied));
        });
        // Once the journal has loaded for this session, resolve delete stamps left behind (GOO-1040):
        // owed cancels first, then a re-run of each old stamp's delete, cancelling one it does not
        // resolve. Once per session; it waits while a delete runs on this phone (entryDeleteSweep).
        if (applied && session.uid) {
          void startEntryDeleteSweep({
            uid: session.uid,
            epoch: get().sessionEpoch,
            isCurrent: session.isCurrent,
            deleteEntry: (entryId, options) => get().deleteEntry(entryId, options),
            reload: (cancelled) => reloadAfterEntryDeleteCancels(get, cancelled),
          });
        }
        return;
      }

      const [entrySnap, partSnap, mentionSnap, insightSnap] = await Promise.all([
        getDocs(query(collection(db, 'users', uid, 'entries'), orderBy('createdAt', 'desc'), limit(50))),
        getDocs(query(collection(db, 'users', uid, 'parts'), orderBy('frequency', 'desc'), limit(20))),
        getDocs(query(collection(db, 'users', uid, 'persons'), orderBy('frequency', 'desc'), limit(20))),
        getDocs(query(collection(db, 'users', uid, 'insights'), orderBy('createdAt', 'desc'), limit(20))),
      ]);

      if (!isCurrent()) return;
      const entries = mapFirestoreEntries(entrySnap);
      const parts = mapFirestoreParts(partSnap);
      const mentions = mapFirestoreMentions(mentionSnap);
      const insights = mapFirestoreInsights(insightSnap);

      session.write(() => {
        const write = loads.claimSuccess(ticket);
        if (write === 'skip') {
          set({ isLoading: false });
          return;
        }
        set(journalLoadSuccessUpdate({
          entries: entries.sort(sortByCreatedAtDesc),
          parts,
          mentions,
          insights,
          // The legacy Firestore path loads a single page and does not paginate.
          hasMoreEntries: false,
          // Nor did it ever hold an import, so the page is every take it shows.
          livedTakes: null,
        }, write, get().loadsApplied));
      });
    } catch (e) {
      if (!isCurrent()) return;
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

  dismissPendingMergeFailureNotice: () => set((state) => {
    const [next, ...rest] = state.pendingMergeFailureNoticeQueue;
    return { pendingMergeFailureNotice: next ?? null, pendingMergeFailureNoticeQueue: rest };
  }),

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
      void sb.loadPrompts(sb.OPEN_PROMPTS_LIMIT)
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
    const session = captureSession(() => get().sessionIdentity());
    return createPipelineWatcher({
      uid,
      entryId,
      session,
      getSnapshotState: () => ({
        pipelineStatuses: get().pipelineStatuses,
        pipelineErrors: get().pipelineErrors,
        isLoading: get().isLoading,
      }),
      applySnapshotUpdate: (update) => set((s) => ({ ...s, ...update })),
      // An entry read by id is not in the feed loadAll reloads, so it is re-read too (GOO-1047).
      reloadAll: async () => {
        await Promise.all([get().loadAll(), refreshDetachedEntry(get, entryId)]);
      },
      clearPipelineStatus: (id) => {
        if (!(id in get().pipelineStatuses)) return;
        set((s) => {
          const next = { ...s.pipelineStatuses };
          delete next[id];
          return { pipelineStatuses: next };
        });
      },
      setPipelineError: (id, message) => {
        set((s) => ({
          pipelineErrors: { ...s.pipelineErrors, [id]: message },
        }));
      },
    });
  },

  watchReflection: (entryId, untilMs) => {
    if (!USE_SUPABASE || !get().uid) return () => {};
    const session = captureSession(() => get().sessionIdentity());
    return createReflectionWatcher({
      entryId,
      session,
      untilMs,
      applyReflection: (reflection) => {
        const entries = withEntryReflection(get().entries, entryId, reflection);
        if (entries) {
          set({ entries });
          return;
        }
        const detachedEntries = withDetachedReflection(get().detachedEntries, entryId, reflection);
        if (detachedEntries) set({ detachedEntries });
      },
    });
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
    await refreshDetachedEntry(get, entryId);
  },

  deleteEntry: async (entryId, { liveStatus, expectedUid, collectionWithdrawn, deleteStamped, entryKeys }) => {
    if (!USE_SUPABASE) throw new Error('Deleting an entry requires the Supabase backend');
    const session = captureSession(() => get().sessionIdentity());
    const uid = expectedUidForSession(session.uid, expectedUid);
    if (!uid) throw new Error('Not authenticated');
    // Loaded on demand: it brings in the recording queue, which the store otherwise never loads.
    const { deleteEntryEverywhere } =
      require('../services/entryDeleteRuntime') as typeof import('../services/entryDeleteRuntime');
    // A take whose entry was deleted, or is being deleted, is named as such: the plan does not count
    // it as owed (GOO-1040).
    const pendingStatuses = Object.fromEntries(
      get().pendingTranscriptions.map((take) => [take.jobId, pendingTakeStatusForDelete(take)]),
    );
    set((s) => ({ entryDeletesInFlight: [...s.entryDeletesInFlight.filter((id) => id !== entryId), entryId] }));
    try {
      const result = await deleteEntryEverywhere({
        entryId,
        uid,
        liveStatus,
        isCurrent: session.isCurrent,
        pendingStatuses,
        collectionWithdrawn,
        deleteStamped,
        entryKeys,
      });
      // Only a delete verify confirmed leaves the store; the reload that follows is the authority.
      // Not awaited: the caller shows the result and leaves the screen now, rather than after a
      // reload during which the screen would show the entry as not found.
      const effect = entryDeleteStoreEffect(result);
      if (effect.drop) session.write(() => set((s) => withoutDeletedEntry(s, entryId)));
      if (effect.reload && session.isCurrent()) {
        void get().loadAll();
        // loadAll never reaches an entry held outside the feed (GOO-1047): re-read that one too, so
        // its stamp, or the cancel that cleared it, shows. A confirmed delete has dropped it.
        if (!effect.drop && entryId in get().detachedEntries) {
          get().loadEntry(entryId).catch(() => {
            // Reported by loadEntry; the screen keeps the row it has.
          });
        }
      }
      return result;
    } catch (e) {
      // A throw (begin's answer lost) comes after the flow sent cancel_entry_delete, which can fail
      // a parked take with no recording (audio_missing): reload so the journal shows it.
      if (session.isCurrent()) void get().loadAll();
      throw e;
    } finally {
      set((s) => ({ entryDeletesInFlight: s.entryDeletesInFlight.filter((id) => id !== entryId) }));
    }
  },

  // Part management (Supabase-only — parts are server-owned; the RPCs are the
  // owner-scoped write path). Each reloads so the parts list reflects the change.
  renamePart: async (partId, name) => {
    if (!USE_SUPABASE) throw new Error('Parts management requires the Supabase backend');
    await requireCollectionGrant(get().uid);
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
    // The edge function quotes the person's own entries to the LLM: a send of journal text (GOO-918).
    await requireCollectionGrant(get().uid);
    const session = captureSession(() => get().sessionIdentity());
    const suggestions = await sb.suggestPartNames(partId, limit);
    // 'insufficient' is the existing shape for "nothing to offer", so a dropped response
    // renders as the empty state the caller already handles rather than a new one.
    return session.isCurrent() ? suggestions : { suggestions: [], source: 'insufficient' };
  },
  // delete_part takes the account from auth.uid() and reads no expected-caller header, so the pin
  // is this check before the send (GOO-1041), as the review's deletes run in turn across reloads.
  deletePart: async (partId, expectedUid, options) => {
    if (!USE_SUPABASE) throw new Error('Parts management requires the Supabase backend');
    const session = captureSession(() => get().sessionIdentity());
    expectedUidForSession(session.uid, expectedUid);
    await sb.deletePart(partId);
    if (options?.reload !== false && session.isCurrent()) await get().loadAll();
  },
  mergeParts: async (primaryId, secondaryId, name, expectedUid) => {
    if (!USE_SUPABASE) throw new Error('Parts management requires the Supabase backend');
    const session = captureSession(() => get().sessionIdentity());
    // A merge without a name sends ids only; one that names the merged part sends that name.
    if (name) await requireCollectionGrant(expectedUidForSession(session.uid, expectedUid));
    await sb.mergeParts(primaryId, secondaryId, name ?? null, null, expectedUidForSession(session.uid, expectedUid));
    if (session.isCurrent()) await get().loadAll();
  },
  renamePerson: async (personId, name) => {
    if (!USE_SUPABASE) throw new Error('Mentions management requires the Supabase backend');
    await requireCollectionGrant(get().uid);
    const result = await sb.renamePerson(personId, name);
    // On collision the server did NOT mutate — leave the list as-is; the caller decides
    // whether to merge. Same contract as renamePart.
    if (!result.collision) await get().loadAll();
    return result;
  },
  updatePersonRelationship: async (personId, relationship) => {
    if (!USE_SUPABASE) throw new Error('Mentions management requires the Supabase backend');
    await requireCollectionGrant(get().uid);
    await sb.updatePersonRelationship(personId, relationship);
    await get().loadAll();
  },
  mergePersons: async (primaryId, secondaryId, expectedUid) => {
    if (!USE_SUPABASE) throw new Error('Merging people requires the Supabase backend');
    const session = captureSession(() => get().sessionIdentity());
    await sb.mergePersons(primaryId, secondaryId, expectedUidForSession(session.uid, expectedUid));
    if (session.isCurrent()) await get().loadAll();
  },
  // Same guards as mergePersons: the delete names the account it was offered to, and only that
  // session reloads after it.
  deletePerson: async (personId, expectedUid, options) => {
    if (!USE_SUPABASE) throw new Error('Deleting a person requires the Supabase backend');
    const session = captureSession(() => get().sessionIdentity());
    await sb.deletePerson(personId, expectedUidForSession(session.uid, expectedUid));
    if (options?.reload !== false && session.isCurrent()) await get().loadAll();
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
  resolvePrompt: async (promptId, status, expectedUid) => {
    if (!USE_SUPABASE) throw new Error('Parts management requires the Supabase backend');
    const session = captureSession(() => get().sessionIdentity());
    await sb.resolvePrompt(promptId, status, expectedUidForSession(session.uid, expectedUid));
    // Both the RPC and local removal belong only to the session that started them.
    session.write(() => {
      set((state) => ({ serverPrompts: state.serverPrompts.filter((p) => p.id !== promptId) }));
    });
  },
  // A local filter, and usually a repeat: a take's stop, its queued pending card and every replay
  // of that card each retire the same prompt. A prompt already gone returns the state itself, so
  // zustand notifies no subscriber and nothing re-renders.
  retireServerPrompt: (promptId) =>
    set((state) =>
      state.serverPrompts.some((p) => p.id === promptId)
        ? { serverPrompts: state.serverPrompts.filter((p) => p.id !== promptId) }
        : state,
    ),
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

  loadEntry: async (entryId) => {
    const { uid } = get();
    if (!uid) return null;
    const session = captureSession(() => get().sessionIdentity());
    const entry = await loadForCurrentSessionWithMonitoring(
      async () => {
        if (USE_SUPABASE) {
          const found = await sb.loadEntry(entryId);
          return found ? toFSEntry(found) : null;
        }
        const snap = await getDoc(doc(db, 'users', uid, 'entries', entryId));
        return snap.exists() ? mapFirestoreEntries({ forEach: (apply) => apply(snap) })[0] : null;
      },
      session,
      null,
      { flow: 'loadEntry', entryId },
    );
    // Scoped like loadInsight (GOO-556): a session that moved gets nothing, not the old account's row.
    if (!session.write(() => set((state) => ({ detachedEntries: withDetachedEntry(state, entryId, entry) })))) return null;
    return entry;
  },

  loadInsight: async (insightId) => {
    const { uid } = get();
    if (!uid) return null;
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      const mapped = await loadForCurrentSessionWithMonitoring(
        async () => {
          const insight = await sb.loadInsight(insightId);
          return insight ? toFSInsight(insight) : null;
        },
        session,
        null,
        { flow: 'loadInsight', insightId },
      );
      if (!mapped) return null;
      // Scoped like loadAll (GOO-556). Returning null rather than the insight is part of
      // the guard: the caller is a detail screen belonging to the session that asked, and
      // handing it another account's row to render would leak it even though the store was
      // never written.
      if (!session.write(() => set((state) => state.insights.some((item) => item.id === mapped.id)
        ? state
        : { insights: [...state.insights, mapped] }))) return null;
      return mapped;
    }
    const insight = await loadForCurrentSessionWithMonitoring(
      async () => {
        const snap = await getDoc(doc(db, 'users', uid, 'insights', insightId));
        if (!snap.exists()) return null;
        const data = snap.data();
        return {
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
        } satisfies FSInsight;
      },
      session,
      null,
      { flow: 'loadInsight', insightId },
    );
    if (!insight) return null;
    // Same session scoping as the Supabase branch above (GOO-556).
    if (!session.write(() => set((state) => state.insights.some((item) => item.id === insight.id)
      ? state
      : { insights: [...state.insights, insight] }))) return null;
    return insight;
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
      return loadForCurrentSessionWithMonitoring(
        () => sb.loadEntryParts(entryId),
        session,
        [],
        { flow: 'loadEntryParts', entryId },
      );
    }
    return loadForCurrentSessionWithMonitoring(
      async () => {
        const snap = await getDocs(collection(db, 'users', uid, 'entries', entryId, 'parts'));
        return mapFirestoreEntryParts(snap);
      },
      session,
      [],
      { flow: 'loadEntryParts', entryId },
    );
  },

  loadEntryPersons: async (entryId: string) => {
    const { uid } = get();
    if (!uid) return [];
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      return loadForCurrentSessionWithMonitoring(
        () => sb.loadEntryPersons(entryId),
        session,
        [],
        { flow: 'loadEntryPersons', entryId },
      );
    }
    return loadForCurrentSessionWithMonitoring(
      async () => {
        const snap = await getDocs(collection(db, 'users', uid, 'entries', entryId, 'persons'));
        return mapFirestoreEntryPersons(snap);
      },
      session,
      [],
      { flow: 'loadEntryPersons', entryId },
    );
  },

  loadPartAppearances: async (partId: string, limit?: number) => {
    const { uid } = get();
    if (!uid) return [];
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      return loadForCurrentSessionWithMonitoring(
        () => sb.loadPartAppearances(partId, limit),
        session,
        [],
        { flow: 'loadPartAppearances', partId },
      );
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
      return loadForCurrentSessionWithMonitoring(
        async () => {
          const part = await sb.loadPart(partId);
          return part ? mapSupabasePart(part) : null;
        },
        session,
        null,
        { flow: 'loadPart', partId },
      );
    }
    return loadForCurrentSessionWithMonitoring(
      async () => {
        const snap = await getDoc(doc(db, 'users', uid, 'parts', partId));
        if (!snap.exists()) return null;
        return mapFirestorePart(snap);
      },
      session,
      null,
      { flow: 'loadPart', partId },
    );
  },

  loadMentionAppearances: async (personId: string, limit?: number) => {
    const { uid } = get();
    if (!uid) return [];
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      return loadForCurrentSessionWithMonitoring(
        () => sb.loadMentionAppearances(personId, limit),
        session,
        [],
        { flow: 'loadMentionAppearances', personId },
      );
    }
    // No efficient reverse entry_persons lookup in Firestore — Supabase-only.
    return [];
  },

  loadRelatedParts: async (personId: string) => {
    const { uid } = get();
    if (!uid || !USE_SUPABASE) return [];
    const session = captureSession(() => get().sessionIdentity());
    return loadForCurrentSessionWithMonitoring(
      () => sb.loadRelatedParts(personId),
      session,
      [],
      { flow: 'loadRelatedParts', personId },
    );
  },

  loadMention: async (personId: string) => {
    const { uid } = get();
    if (!uid) return null;
    const session = captureSession(() => get().sessionIdentity());
    if (USE_SUPABASE) {
      return loadForCurrentSessionWithMonitoring(
        async () => {
          const mention = await sb.loadMention(personId);
          return mention ? mapSupabaseMention(mention) : null;
        },
        session,
        null,
        { flow: 'loadMention', personId },
      );
    }
    return loadForCurrentSessionWithMonitoring(
      async () => {
        const snap = await getDoc(doc(db, 'users', uid, 'persons', personId));
        if (!snap.exists()) return null;
        return mapFirestoreMention(snap);
      },
      session,
      null,
      { flow: 'loadMention', personId },
    );
  },
}));

/**
 * Publishes the spent-claim notice for the root presenter. Only the merge retry calls this, and it
 * decides when (GOO-524): the store keeps no rule of its own about it.
 */
function publishPendingMergeFailureNotice(reason: ObservableClaimFailure): void {
  const warning = mergeClaimFailureWarning(reason);
  const notice = { reason, title: warning.title, message: warning.message };
  useJournalStore.setState((state) => ({
    pendingMergeFailureNotice: state.pendingMergeFailureNotice ?? notice,
    pendingMergeFailureNoticeQueue: state.pendingMergeFailureNotice
      ? [...state.pendingMergeFailureNoticeQueue, notice]
      : state.pendingMergeFailureNoticeQueue,
  }));
}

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
