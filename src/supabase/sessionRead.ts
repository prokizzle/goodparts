/**
 * What a DATA call may do about the Supabase session: use it, wait for one being created, or
 * give up. Never create one.
 *
 * `ensureSupabaseAuth()` creates an anonymous user whenever it finds no session, and every data
 * helper used to call it. That made signing someone up a side effect of reading their journal.
 * After a sign-out, any stale async path still running — a polling tick, a realtime
 * subscription starting up, a pipeline watcher's first status read — could reach a helper and
 * mint a fresh anonymous session, silently undoing the sign-out (GOO-559). Review on #364 and
 * #365 found that path three times in one watcher, each patched at its call site.
 *
 * Creating a session is now a bootstrap decision: only `initialize()` calls
 * `ensureSupabaseAuth()`. Data helpers call `requireSupabaseSession()`, whose rules are here.
 *
 * Pure so the rule is tested without supabase-js in the test environment.
 */

/** Thrown by a data call made when there is no session and none is being created. */
export class NoSupabaseSessionError extends Error {
  constructor() {
    super('No Supabase session');
    this.name = 'NoSupabaseSessionError';
  }
}

export type SessionReadOutcome =
  | { kind: 'use'; uid: string }
  /**
   * A bootstrap sign-in is already running. Waiting for it is not creating a session: it
   * keeps launch-time callers working — push registration runs alongside the first bootstrap
   * on a fresh install — without letting a data call start a sign-up of its own.
   */
  | { kind: 'await-sign-in' }
  | { kind: 'no-session' };

export function sessionReadOutcome(
  sessionUserId: string | null,
  signInInFlight: boolean,
): SessionReadOutcome {
  if (sessionUserId !== null) return { kind: 'use', uid: sessionUserId };
  if (signInInFlight) return { kind: 'await-sign-in' };
  return { kind: 'no-session' };
}

export function isNoSupabaseSession(e: unknown): e is NoSupabaseSessionError {
  return e instanceof NoSupabaseSessionError;
}
