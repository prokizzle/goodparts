import type { Session } from '@supabase/supabase-js';

import { accessTokenClaims } from '../supabase/jwtClaims';
import type { BindOutcome } from '../supabase/sessionBind';

/**
 * Ensure-bound-on-launch (GOO-855 PR2): binds an anonymous session that no sign-in bound, such as
 * one minted at first launch or restored from before this build. Sign-ins bind their own session
 * (auth.ts); this covers the rest.
 *
 * Rules, in order:
 *   1. Nothing while a native sign-in is in flight: it is about to replace or upgrade the session.
 *   2. Only an anonymous session (is_anonymous) with no app claim. A permanent session can only be
 *      bound with the sign-in's id_token, which is gone by now.
 *   3. At most one attempt per session_id per launch (per process), whatever the outcome.
 *      Bootstrap re-runs on every sign-in, sign-out and stale restart. A caller that arrives
 *      while that attempt is in flight gets the same promise and result, so a second bootstrap
 *      waits for the bind (and the refresh it may owe) rather than moving on at once; one that
 *      arrives after it settled gets 'attempted'.
 *   4. Nothing for a session whose marker is stored.
 *   5. The marker is stored only after 'done' (200 or 409). A 200 while the access-token hook is
 *      off or rolled back leaves the JWT without the claim, so without the marker every launch
 *      would bind again. A 404 (function absent) stores nothing, and rule 3 still caps it at one
 *      attempt per launch. The refresh after 'done' is the injected `bind`'s to owe
 *      (ensureBoundOnLaunch.ts), for the bootstrap to start once its own reads have settled:
 *      neither the result nor the marker waits on it.
 *
 *   6. A bind that ended 'failed' (no answer, an outage) or 'error' (it threw) is tried again for
 *      the same session after LAUNCH_BIND_RETRY_DELAYS_MS (goodparts-a7x). Each retry is a bind of
 *      its own, so it reads the session, the marker and the sign-in flag again first. Retries bind
 *      only in the foreground, checked when the delay ends and again just before the bind: one that
 *      finds the background waits, due, for the app to come back. A retry never runs beside another
 *      attempt on that session; a bootstrap that arrives during one shares it (rule 3), and a
 *      bootstrap attempt replaces one still waiting or reading. A bootstrap that finds another
 *      session, or none, cancels the retry, and an attempt that settles after another session took
 *      over schedules nothing. After the last delay it gives up, and reports once. A retry that
 *      binds starts the refresh it owes, unless a bootstrap joined it and will start it itself.
 *
 * Never throws. Fire-and-forget from the bootstrap.
 */
export const BOUND_MARKER_PREFIX = 'goodparts:bound:';

/**
 * The waits before each retry of a failed launch bind: 30 s, 2 min, 10 min, then every 30 min, six
 * in all. The first launch bind already retries twice within its own 20 s bound (sessionBind.ts), so
 * these cover an outage that outlasts it, like the 2026-10 ones that left first launches unbound.
 */
export const LAUNCH_BIND_RETRY_DELAYS_MS: readonly number[] = [
  30_000, 120_000, 600_000, 1_800_000, 1_800_000, 1_800_000,
];

export function boundMarkerKey(sessionId: string): string {
  return `${BOUND_MARKER_PREFIX}${sessionId}`;
}

export interface LaunchBindDeps {
  getSession: () => Promise<Session | null>;
  isSignInActive: () => boolean;
  /** Whether the marker is stored. Expected not to throw; an unreadable store reads as false. */
  readMarker: (key: string) => Promise<boolean>;
  /** Expected not to throw; a failed write is the implementation's to report. */
  writeMarker: (key: string) => Promise<void>;
  /** `retry` is 0 for the launch attempt, then 1, 2, ... for each retry of it. */
  bind: (session: Session, retry: number) => Promise<BindOutcome>;
  breadcrumb: (message: string, data?: Record<string, string | number>) => void;
  /** Whether the app is in the foreground (AppState 'active'). */
  isForeground: () => boolean;
  /** Runs `run` once after `ms`; returns its cancel. */
  setTimer: (run: () => void, ms: number) => () => void;
  /** Calls `listener` each time the app comes to the foreground. Called at most once. */
  onForeground: (listener: () => void) => void;
  /** Starts the refresh a retry's 'done' bind owes (oweBoundSessionRefresh), when no bootstrap will. */
  startOwedRefresh: () => void;
  /** The last retry failed too: one report, with no session or user id. */
  gaveUp: (detail: { attempts: number; after: RetryCause }) => void;
}

/** The outcomes worth another try: the bind never got an answer, or it threw. */
type RetryCause = 'failed' | 'error';

function isRetryCause(result: LaunchBindResult): result is RetryCause {
  return result === 'failed' || result === 'error';
}

/** The one retry waiting, for one session. `due` is set when its delay ended in the background. */
interface PendingRetry {
  /** Tells this retry's timer from a cancelled one that fires anyway. */
  id: number;
  sessionId: string;
  retry: number;
  after: RetryCause;
  cancel: () => void;
  due: boolean;
}

export type LaunchBindResult =
  | BindOutcome
  | 'sign-in-active'
  | 'no-session'
  | 'not-eligible'
  | 'attempted'
  | 'marked'
  | 'error'
  /** A retry that found the app in the background after its reads; it binds on the next 'active'. */
  | 'backgrounded';

export function createLaunchBinder(deps: LaunchBindDeps): () => Promise<LaunchBindResult> {
  const attempted = new Set<string>();
  /** The attempt in flight per session_id, shared with every caller that arrives meanwhile. */
  const inFlight = new Map<string, Promise<LaunchBindResult>>();
  /** Sessions whose in-flight retry a bootstrap joined: that bootstrap starts the owed refresh. */
  const joined = new Set<string>();
  /** The session the newest bootstrap read. An attempt for any other is superseded. */
  let currentSessionId: string | null = null;
  let pendingRetry: PendingRetry | null = null;
  let retrySeq = 0;
  let listening = false;

  const settle = async (session: Session, sessionId: string, retry: number): Promise<LaunchBindResult> => {
    const key = boundMarkerKey(sessionId);
    if (await deps.readMarker(key)) return 'marked';
    if (deps.isSignInActive()) {
      // Not an attempt: give the session back so a later bootstrap this launch can try.
      attempted.delete(sessionId);
      return 'sign-in-active';
    }
    // The reads above can outlast the app's time in the foreground. A retry binds only there.
    if (retry > 0 && !deps.isForeground()) return 'backgrounded';
    const outcome = await deps.bind(session, retry);
    if (outcome === 'done') await deps.writeMarker(key);
    return outcome;
  };

  const attempt = async (
    session: Session,
    sessionId: string,
    retry: number,
    after: RetryCause,
  ): Promise<LaunchBindResult> => {
    let result: LaunchBindResult;
    try {
      result = await settle(session, sessionId, retry);
    } catch {
      deps.breadcrumb('launch bind failed');
      result = 'error';
    } finally {
      inFlight.delete(sessionId);
    }
    // A retry runs on its timer, after its bootstrap finished. Unless a bootstrap joined it (and
    // starts the refresh once its own reads settle), nothing else will start what the bind owes.
    if (retry > 0 && result === 'done' && !joined.has(sessionId)) deps.startOwedRefresh();
    joined.delete(sessionId);
    afterAttempt(sessionId, retry, after, result);
    return result;
  };

  /**
   * Claims the session and publishes its attempt before any await, so callers share it. It
   * replaces any retry still waiting for the session: never two attempts on one.
   */
  const start = (session: Session, sessionId: string, retry: number, after: RetryCause): Promise<LaunchBindResult> => {
    cancelRetry();
    attempted.add(sessionId);
    const started = attempt(session, sessionId, retry, after);
    inFlight.set(sessionId, started);
    return started;
  };

  const cancelRetry = (): void => {
    pendingRetry?.cancel();
    pendingRetry = null;
  };

  const listen = (): void => {
    if (listening) return;
    listening = true;
    deps.onForeground(() => {
      if (pendingRetry?.due) void runRetry(pendingRetry);
    });
  };

  /** Schedules retry number `retry`, or gives up when the delays are spent. */
  const schedule = (sessionId: string, retry: number, after: RetryCause): void => {
    cancelRetry();
    const ms = LAUNCH_BIND_RETRY_DELAYS_MS[retry - 1];
    if (ms === undefined) {
      deps.gaveUp({ attempts: retry, after });
      return;
    }
    listen();
    retrySeq += 1;
    const id = retrySeq;
    pendingRetry = { id, sessionId, retry, after, due: false, cancel: deps.setTimer(() => onTimer(id), ms) };
  };

  /** Keeps a retry whose delay has already run as due, for the next time the app is active. */
  const park = (sessionId: string, retry: number, after: RetryCause): void => {
    cancelRetry();
    retrySeq += 1;
    pendingRetry = { id: retrySeq, sessionId, retry, after, due: true, cancel: NO_TIMER };
  };

  const onTimer = (id: number): void => {
    if (pendingRetry?.id !== id) return;
    if (deps.isForeground()) void runRetry(pendingRetry);
    else pendingRetry = { ...pendingRetry, due: true };
  };

  const afterAttempt = (sessionId: string, retry: number, after: RetryCause, result: LaunchBindResult): void => {
    // Another session took over while this one was binding: its retries are its own.
    if (sessionId !== currentSessionId) return;
    if (isRetryCause(result)) schedule(sessionId, retry + 1, result);
    // A sign-in that held a retry back: wait the same delay again, for the session it leaves.
    else if (result === 'sign-in-active' && retry > 0) schedule(sessionId, retry, after);
    else if (result === 'backgrounded') park(sessionId, retry, after);
  };

  const runRetry = async (due: PendingRetry): Promise<void> => {
    // Reserved, not cleared, while the session is read: a bootstrap attempt or another session
    // replaces the reservation, and this retry then stands down.
    pendingRetry = { ...due, due: false, cancel: NO_TIMER };
    let session: Session | null;
    try {
      session = await deps.getSession();
    } catch {
      session = null;
    }
    if (pendingRetry?.id !== due.id) return;
    pendingRetry = null;
    // No session to read is the outage itself, most often: an expired token whose refresh failed
    // reads as none. A sign-out would have run a bootstrap and cancelled this retry. So it counts
    // as a failed try, and the next delay, or the give-up report, follows.
    if (!session) {
      deps.breadcrumb('launch bind retry: no session', { attempt: due.retry });
      schedule(due.sessionId, due.retry + 1, 'error');
      return;
    }
    // Another session replaced it: that one gets its own attempt from its bootstrap.
    if (eligibleSessionId(session) !== due.sessionId) return;
    deps.breadcrumb('launch bind retry', { attempt: due.retry, after: due.after });
    await start(session, due.sessionId, due.retry, due.after);
  };

  const run = async (): Promise<LaunchBindResult> => {
    if (deps.isSignInActive()) return 'sign-in-active';
    const session = await deps.getSession();
    const sessionId = session ? eligibleSessionId(session) : null;
    currentSessionId = sessionId;
    // The session a retry waits for is gone: a sign-in, a sign-out, or a fresh anonymous one.
    if (pendingRetry && pendingRetry.sessionId !== sessionId) cancelRetry();
    if (!session) return 'no-session';
    if (sessionId === null) return 'not-eligible';
    const pending = inFlight.get(sessionId);
    if (pending) {
      joined.add(sessionId);
      return pending;
    }
    if (attempted.has(sessionId)) return 'attempted';
    return start(session, sessionId, 0, 'failed');
  };

  return async () => {
    try {
      return await run();
    } catch {
      deps.breadcrumb('launch bind failed');
      return 'error';
    }
  };
}

/** A parked or reserved retry has no timer left to cancel. */
const NO_TIMER = (): void => {};

/** The session_id of an anonymous session with no app claim, the only kind this binds; else null. */
function eligibleSessionId(session: Session): string | null {
  const claims = accessTokenClaims(session.access_token);
  if (!claims?.isAnonymous || claims.app !== null) return null;
  return claims.sessionId;
}
