import { create } from 'zustand';
import * as Sentry from '@sentry/react-native';
import { addAppBreadcrumb } from '../services/sentry';
import { collection, query, orderBy, limit, getDocs, getDoc, addDoc, Timestamp, doc, onSnapshot, updateDoc } from 'firebase/firestore';
import { db, ensureAuthenticated } from '../firebase/config';
import { USE_SUPABASE, ensureSupabaseAuth } from '../supabase/config';
import * as sb from '../supabase/journal';
import { getOnboardingProfile, saveOnboardingProfile } from '../services/onboardingProfile';
import { shouldSeedPrompts } from './onboardingSeedGate';
import { isExpectedGateRejection } from '../data/trial';
import { roleCategoryToColor } from '../design-tokens/colors';
import { dateFromTimestamp, sortByCreatedAtDesc } from './dateHelpers';

export interface PipelineStatusRecord {
  status: string;
  displayName: string;
  fraction: number | null;
  errorMessage?: string;
  finishedAt?: number;
  /** Last non-terminal stage key seen; used so failed jobs render the stage they failed at. */
  lastStageKey?: string;
}

interface FSInsight {
  id: string; type: string; title: string; body: string;
  icon: string; accentColor: string; priority: number;
  isRead: boolean; createdAt?: Date;
}

export interface FSPart {
  id: string; name: string; canonicalName: string;
  roleCategory: string; description?: string; summary?: string; frequency?: number;
  firstSeen?: Date; lastSeen?: Date;
  color?: string;
}

export interface FSMention {
  id: string; name: string; canonicalName: string;
  type: 'person' | 'place' | 'situation' | 'scenario';
  frequency?: number; associatedPartIds?: string[];
  firstMentioned?: Date; lastMentioned?: Date; summary?: string;
}

interface FSEntry {
  id: string; transcript: string;
  status: string; title?: string; partsCount?: number;
  parts?: Array<{ name: string; roleCategory: string }>;
  analysis?: { mood?: { primary?: string }; themes?: string[]; summary?: string };
  createdAt?: Date;
  updatedAt?: Date;
  analysisError?: string;
}

interface JournalState {
  uid: string | null; isAuthenticated: boolean; isLoading: boolean;
  entries: FSEntry[]; parts: FSPart[]; mentions: FSMention[]; insights: FSInsight[];
  pipelineStatuses: Record<string, PipelineStatusRecord>;
  pipelineErrors: Record<string, string>;
  error: string | null;
  entryIds: string[];
  /** Free-trial entries used (server counter); gates recording before the paywall. */
  trialEntriesUsed: number;
  /** Server-side subscription status (RevenueCat-truth fallback when isPro lags). */
  subscriptionStatus: string | null;
  /** Server-generated typed prompts, ranked — the client shows the top one. */
  serverPrompts: sb.ServerPrompt[];

  initialize: () => Promise<void>;
  maybeSeedOnboardingPrompts: () => Promise<void>;
  addEntry: (transcript: string, duration?: number, promptId?: string | null) => Promise<void>;
  loadAll: () => Promise<void>;
  watchPipeline: (entryId: string) => () => void;
  retryEntry: (entryId: string) => Promise<void>;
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
    Array<{ entryId: string; quote: string | null; sentiment: number | null; createdAt: string | null }>
  >;
  loadPart: (partId: string) => Promise<FSPart | null>;
  loadMentionAppearances: (
    personId: string,
    limit?: number,
  ) => Promise<Array<{ entryId: string; context: string | null; createdAt: string | null }>>;
  loadMention: (personId: string) => Promise<FSMention | null>;
}

export const useJournalStore = create<JournalState>((set, get) => ({
  uid: null, isAuthenticated: false, isLoading: true,
  entries: [], parts: [], mentions: [], insights: [],
  pipelineStatuses: {}, pipelineErrors: {}, entryIds: [],
  trialEntriesUsed: 0,
  subscriptionStatus: null,
  serverPrompts: [],
  error: null,

  initialize: async () => {
    addAppBreadcrumb('auth', 'Journal store bootstrap started');
    try {
      set({ isLoading: true, error: null });
      const uid = USE_SUPABASE ? await ensureSupabaseAuth() : await ensureAuthenticated();
      set({ uid, isAuthenticated: true });
      addAppBreadcrumb('auth', USE_SUPABASE ? 'Supabase auth ready' : 'Firebase auth ready');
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
      Sentry.captureException(e, {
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
      Sentry.captureException(e, { tags: { module: 'journal', flow: 'seedPrompts' } });
    }
  },

  addEntry: async (transcript: string, audioDuration?: number, promptId?: string | null) => {
    const { uid } = get();
    if (!uid) throw new Error('Not authenticated');
    const trimmed = transcript.trim();
    if (!trimmed) throw new Error('Cannot save an empty entry');
    if (USE_SUPABASE) {
      try {
        await sb.submitEntry(trimmed, audioDuration, promptId);
      } catch (e) {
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
          Sentry.captureException(e, {
            tags: { flow: 'submitEntry', code: pgErr?.code },
            extra: { message: pgErr?.message, details: pgErr?.details, hint: pgErr?.hint },
          });
        }
        throw e;
      }
    } else {
      await addDoc(collection(db, 'users', uid, 'entries'), {
        transcript: trimmed,
        status: 'received',
        audioDuration: audioDuration ?? null,
        promptId: promptId ?? null,
        createdAt: Timestamp.now(),
      });
    }
    // The entry is already saved. loadAll handles its own errors internally
    // (sets store error, never rethrows), so this best-effort refresh can't
    // surface as a save failure.
    await get().loadAll();
  },

  loadAll: async () => {
    const { uid } = get();
    if (!uid) return;
    try {
      set({ isLoading: true });

      if (USE_SUPABASE) {
        const [e, p, m, i, prof, prompts] = await Promise.all([
          sb.loadEntries(50),
          sb.loadParts(20),
          sb.loadMentions(20),
          sb.loadInsights(20),
          // A profile-fetch failure must not blank the whole screen; keep the
          // current trial count + subscription status for this load.
          sb.loadProfile().catch(() => ({
            trialEntriesUsed: get().trialEntriesUsed,
            subscriptionStatus: get().subscriptionStatus,
          })),
          // Prompts are non-critical; keep the current set on a fetch failure.
          sb.loadPrompts(20).catch(() => get().serverPrompts),
        ]);
        const sbEntries: FSEntry[] = e.map((x) => ({
          id: x.id, transcript: x.transcript, status: x.status, title: x.title,
          partsCount: x.partsCount, parts: undefined,
          analysis: x.analysis, createdAt: x.createdAt, updatedAt: x.updatedAt,
          analysisError: x.analysisError,
        }));
        const sbParts: FSPart[] = p.map((x) => ({
          id: x.id, name: x.name, canonicalName: x.canonicalName, roleCategory: x.roleCategory,
          description: x.description, summary: x.summary, frequency: x.frequency,
          firstSeen: x.firstSeen, lastSeen: x.lastSeen, color: x.color,
        }));
        const sbMentions: FSMention[] = m.map((x) => ({
          id: x.id, name: x.name, canonicalName: x.canonicalName || x.name,
          type: x.type, frequency: x.frequency,
          firstMentioned: x.firstMentioned, lastMentioned: x.lastMentioned, summary: x.summary,
        }));
        const sbInsights: FSInsight[] = i.map((x) => ({
          id: x.id, type: x.type, title: x.title, body: x.body,
          icon: x.icon ?? '', accentColor: x.accentColor ?? '#c4956a',
          priority: x.priority, isRead: x.isRead, createdAt: x.createdAt,
        }));
        set({
          entries: sbEntries.sort(sortByCreatedAtDesc),
          parts: sbParts, mentions: sbMentions, insights: sbInsights,
          trialEntriesUsed: prof.trialEntriesUsed,
          subscriptionStatus: prof.subscriptionStatus,
          serverPrompts: prompts,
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
          color: roleCategoryToColor(data.roleCategory || 'unknown'),
        });
      });

      const mentions: FSMention[] = [];
      mentionSnap.forEach((d) => {
        const data = d.data();
        mentions.push({
          id: d.id, name: data.name || '', canonicalName: data.canonicalName || data.name || '',
          type: data.type || 'person', frequency: data.frequency,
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
          body: data.body || '', icon: data.icon || '', accentColor: data.accentColor || '#c4956a',
          priority: data.priority || 0, isRead: data.isRead || false,
          createdAt: dateFromTimestamp(data.createdAt),
        });
      });

      set({ entries: entries.sort(sortByCreatedAtDesc), parts, mentions, insights, isLoading: false, error: null });
    } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'loadAll' } });
      set({ error: String(e), isLoading: false });
    }
  },

  watchPipeline: (entryId) => {
    const { uid } = get();
    if (!uid) return () => {};
    const stages: Record<string, { displayName: string; fraction: number | null }> = {
      received: { displayName: 'Preparing', fraction: 0.05 },
      cleaning: { displayName: 'Cleaning', fraction: 0.15 },
      analyzing: { displayName: 'Analyzing', fraction: 0.35 },
      detecting_persons: { displayName: 'Detecting', fraction: 0.55 },
      mapping: { displayName: 'Mapping', fraction: 0.7 },
      forecasting: { displayName: 'Forecast', fraction: 0.85 },
      synthesizing: { displayName: 'Synthesizing', fraction: 0.95 },
      enriched: { displayName: 'Complete', fraction: 1.0 },
      failed: { displayName: 'Failed', fraction: null },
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
          Sentry.captureException(e, { tags: { flow: 'loadAllAfterPipeline', entryId } });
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
          Sentry.captureException(e, { tags: { flow: 'pipelineSnapshot', entryId } });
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
            Sentry.captureException(e, { tags: { flow: 'pipelinePollGiveUp', entryId } });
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
          Sentry.captureException(e, { tags: { flow: 'pipelinePoll', entryId } });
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
            Sentry.captureException(e, { tags: { flow: 'pipelineSeed', entryId } });
          }
        })
        .catch((err) => {
          Sentry.captureException(err, { tags: { flow: 'pipelineListener', entryId } });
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
          Sentry.captureException(e, { tags: { flow: 'pipelineSnapshot', entryId } });
        }
      },
      (err) => {
        Sentry.captureException(err, { tags: { flow: 'pipelineListener', entryId } });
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
        Sentry.captureException(e, { tags: { flow: 'loadEntryParts', entryId } });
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
      Sentry.captureException(e, { tags: { flow: 'loadEntryParts', entryId } });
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
        Sentry.captureException(e, { tags: { flow: 'loadEntryPersons', entryId } });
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
      Sentry.captureException(e, { tags: { flow: 'loadEntryPersons', entryId } });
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
        Sentry.captureException(e, { tags: { flow: 'loadPartAppearances', partId } });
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
        return await sb.loadPart(partId);
      } catch (e) {
        Sentry.captureException(e, { tags: { flow: 'loadPart', partId } });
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
      Sentry.captureException(e, { tags: { flow: 'loadPart', partId } });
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
        Sentry.captureException(e, { tags: { flow: 'loadMentionAppearances', personId } });
        return [];
      }
    }
    // No efficient reverse entry_persons lookup in Firestore — Supabase-only.
    return [];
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
              frequency: m.frequency,
              firstMentioned: m.firstMentioned,
              lastMentioned: m.lastMentioned,
              summary: m.summary,
            }
          : null;
      } catch (e) {
        Sentry.captureException(e, { tags: { flow: 'loadMention', personId } });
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
        type: (data.type || 'person') as 'person' | 'place' | 'situation' | 'scenario',
        frequency: typeof data.frequency === 'number' ? data.frequency : undefined,
        firstMentioned: dateFromTimestamp(data.firstMentioned) ?? undefined,
        lastMentioned: dateFromTimestamp(data.lastMentioned) ?? undefined,
        summary: data.summary ?? undefined,
      };
    } catch (e) {
      Sentry.captureException(e, { tags: { flow: 'loadMention', personId } });
      return null;
    }
  },
}));
