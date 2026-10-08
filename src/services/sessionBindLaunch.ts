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
 * Never throws. Fire-and-forget from the bootstrap.
 */
export const BOUND_MARKER_PREFIX = 'goodparts:bound:';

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
  bind: (session: Session) => Promise<BindOutcome>;
  breadcrumb: (message: string) => void;
}

export type LaunchBindResult =
  | BindOutcome
  | 'sign-in-active'
  | 'no-session'
  | 'not-eligible'
  | 'attempted'
  | 'marked'
  | 'error';

export function createLaunchBinder(deps: LaunchBindDeps): () => Promise<LaunchBindResult> {
  const attempted = new Set<string>();
  /** The attempt in flight per session_id, shared with every caller that arrives meanwhile. */
  const inFlight = new Map<string, Promise<LaunchBindResult>>();

  const settle = async (session: Session, sessionId: string): Promise<LaunchBindResult> => {
    const key = boundMarkerKey(sessionId);
    if (await deps.readMarker(key)) return 'marked';
    if (deps.isSignInActive()) {
      // Not an attempt: give the session back so a later bootstrap this launch can try.
      attempted.delete(sessionId);
      return 'sign-in-active';
    }
    const outcome = await deps.bind(session);
    if (outcome === 'done') await deps.writeMarker(key);
    return outcome;
  };

  const attempt = async (session: Session, sessionId: string): Promise<LaunchBindResult> => {
    try {
      return await settle(session, sessionId);
    } catch {
      deps.breadcrumb('launch bind failed');
      return 'error';
    } finally {
      inFlight.delete(sessionId);
    }
  };

  const run = async (): Promise<LaunchBindResult> => {
    if (deps.isSignInActive()) return 'sign-in-active';
    const session = await deps.getSession();
    if (!session) return 'no-session';
    const claims = accessTokenClaims(session.access_token);
    if (!claims?.isAnonymous || claims.app !== null || claims.sessionId === null) return 'not-eligible';
    const { sessionId } = claims;
    const pending = inFlight.get(sessionId);
    if (pending) return pending;
    if (attempted.has(sessionId)) return 'attempted';
    // Claimed and published before any await, so a concurrent bootstrap shares this attempt.
    attempted.add(sessionId);
    const started = attempt(session, sessionId);
    inFlight.set(sessionId, started);
    return started;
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
