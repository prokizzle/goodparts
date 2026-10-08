import * as Sentry from '@sentry/react-native';
import type { Session } from '@supabase/supabase-js';

import { supabase } from './config';
import { accessTokenClaims } from './jwtClaims';

/**
 * Binds a session that was just minted to GoodParts (GOO-855, ADR 022 amendment). The refresh that
 * makes the next access token carry the `app` claim the access-token hook stamps is separate: the
 * caller records it with oweBoundSessionRefresh, and the store's next bootstrap starts it,
 * without awaiting it, once its own reads have settled (startOwedBoundSessionRefresh).
 *
 * Contract (backend/supabase/functions/bind-session/handler.ts):
 *   POST functions/v1/bind-session, Authorization: Bearer <the MINTED session's access token>.
 *   The caller is read from that JWT alone; there is no expected-caller header.
 *   Body: {app:'goodparts'} for an anonymous session (asserted evidence), or
 *         {app:'goodparts', provider, id_token} for every permanent one. No nonce is sent: Apple
 *         gets none today and Google's is ignored (D3, follow-up GOO-1000).
 *
 * The token is the minted session's, passed in, never a re-read of global auth state: a re-read
 * could name whichever account is live by the time this runs. supabase-js keeps a caller-supplied
 * Authorization header.
 *
 * Failure policy. Nothing here throws and nothing fails a sign-in; only status, a fixed-vocabulary
 * error code, the call site and the provider are ever reported. Never a token, an id_token, an
 * email or a response body.
 *   200        bound, already_bound or upgraded: 'done'. The caller owes one refresh.
 *   409        the session's first app was another one (a first bind never changes): settle as
 *              'done' anyway, with a warning breadcrumb. Retrying cannot change it.
 *   404        the function is not deployed (rollout, or rolled back): breadcrumb, 'absent'.
 *   401        not_authenticated, session_gone, or a gateway 401: the session ended or rotated
 *              between the mint and this call. Breadcrumb, 'skipped'.
 *   403 not_anonymous   an asserted bind after a sign-in upgraded the session: breadcrumb, 'skipped'.
 *   403 other  token or evidence refused (identity_mismatch, replayed, session_older_than_token,
 *              token_*, nonce_mismatch, app_mismatch). On a real fresh sign-in this means
 *              misconfiguration (aud/azp lists, clock), so a warning message tagged with the code.
 *              No retry: the id_token is single-use and would be refused as replayed or too old.
 *   400, 405   the client and the function disagree on the contract: an error-level message.
 *   other 4xx  a warning message.
 *   5xx, network, relay   an outage, not a verdict: tried again, at most BIND_RETRY_DELAYS_MS.length
 *              times (3 attempts), after each delay in turn, with a warning breadcrumb per retry.
 *              bind-session answers 503 provider_keys_unavailable when Apple's or Google's key set
 *              cannot be fetched and 503 auth_unavailable when GoTrue cannot check the caller;
 *              both clear on their own, and the id_token was never consumed, so a retry can bind.
 *              Once the attempts run out, one exception tagged with the last answer's status and
 *              code (or transport failure), not one per attempt.
 *   timeout    an exception. When the deadline cut short a run that was retrying an outage, it
 *              also carries that last outage's status and code (or `last_failure`, the transport
 *              failure), so a provider or auth outage that outlasts the deadline is not filed as a
 *              plain timeout.
 * Only 401, 403 and the other 4xx are final; retrying a refused id_token would only be refused as
 * replayed or too old, and a 404 means the function is not there to answer.
 *
 * Bounded: every attempt and the backoffs between them settle within `timeoutMs`, by a race,
 * because supabase-js awaits a session read the abort signal cannot interrupt. Retries never
 * extend the deadline: a backoff wakes early when it fires, and no request starts after it. The
 * backoffs (4 s in all) sit well inside the 20 s sign-in step and far inside the id_token's
 * ten-minute age limit. The deadline reports once, and the run it abandoned goes quiet, including
 * a pending backoff or retry: functions-js answers an aborted fetch with a FunctionsFetchError,
 * which must not be counted again as a network failure.
 *
 * The refresh is outside the bind and outside every deadline, because auth-js takes no abort
 * signal: a stalled refreshSession() keeps holding its session lock, and every session read made
 * after it (supabase-js's own token read included) queues behind that lock past any race. Started
 * at the end of a sign-in, it would hold up the bootstrap the sign-in screen runs next, whose
 * session read has no deadline, and the claim redemption and load that follow it. So a sign-in
 * (nativeSignIn's finally) and the launch binder only record it (oweBoundSessionRefresh), and the
 * store's bootstrap starts it once its auth read, launch bind, claim redemption and load have
 * settled (startOwedBoundSessionRefresh); nothing ever awaits it. It is never started while a
 * native sign-in runs: a refresh of the still-anonymous session that hung there would hold up the
 * sign-in's linkIdentity, session switch and claim redemption. The check runs at the slot and again
 * right before refreshSession(), so a sign-in that starts while the session is being read also
 * defers it. The bootstrap then leaves it owed, and the bootstrap the sign-in runs next starts it, or
 * the newer one the sign-in owes in its place. What this does not cover: a read made after
 * refreshSession() has been called, such as a later foreground claim retry or a sign-in begun while
 * it is in flight, still queues behind a refresh that hangs, as it would behind a hung auto-refresh.
 * refreshSession() is called with no argument,
 * and only while the live session is still the minted one (same session_id): given an old session,
 * auth-js would save it over the live one. If the device moved on, no bootstrap follows, or the
 * refresh fails or hangs, the next auto-refresh stamps the claim instead; a failure is a breadcrumb
 * and changes no outcome or bound marker.
 *
 * NEVER call bindMintedSession or startOwedBoundSessionRefresh from an onAuthStateChange callback:
 * auth-js holds its session lock while it awaits subscribers, and both the invoke's token read and
 * the refresh need that lock.
 */

export type BindProvider = 'apple' | 'google';

/** The provider id_token of the sign-in that minted the session. Null for an anonymous session. */
export interface BindEvidence {
  provider: BindProvider;
  idToken: string;
}

export type BindSite =
  | 'linkIdentity'
  | 'signInWithoutClaim'
  | 'switchAndRedeemClaim'
  | 'failedSwitch'
  | 'launch';

/**
 * 'done' (200 or 409) is the only outcome the launch guard records as settled, and the only one
 * after which a caller owes a refresh (oweBoundSessionRefresh); see sessionBindLaunch.
 */
export type BindOutcome = 'done' | 'absent' | 'skipped' | 'refused' | 'failed';

export const BIND_SESSION_FUNCTION = 'bind-session';
export const BIND_APP = 'goodparts';
/** The default bound on the POST and its retries. Sign-in sites pass their own step bound. */
export const BIND_TIMEOUT_MS = 20_000;
/**
 * The wait before each retry of an outage (5xx or transport failure); its length is the retry
 * count. Inside `timeoutMs`, which still wins.
 */
export const BIND_RETRY_DELAYS_MS: readonly number[] = [1_000, 3_000];

const FLOW = 'bindSession';
/** The error codes bind-session can answer with. Anything else is reported as 'other'. */
const KNOWN_CODES = new Set([
  'conflict',
  'not_authenticated',
  'session_gone',
  'invalid_body',
  'method_not_allowed',
  'not_anonymous',
  'identity_mismatch',
  'replayed',
  'session_older_than_token',
  'token_invalid',
  'token_expired',
  'token_too_old',
  'token_wrong_issuer',
  'token_wrong_audience',
  'token_wrong_azp',
  'nonce_mismatch',
  'app_mismatch',
  'internal',
  'server_misconfigured',
  'auth_unavailable',
  'provider_keys_unavailable',
]);
const TRANSPORT_FAILURES = new Set(['FunctionsFetchError', 'FunctionsRelayError']);
const CONTRACT_BUG_STATUSES = new Set([400, 405]);

type Answer =
  | { kind: 'ok' }
  | { kind: 'http'; status: number; code: string }
  | { kind: 'transport'; failure: string };

type Outage = { kind: 'http'; status: number; code: string } | { kind: 'transport'; failure: string };

const TIMED_OUT = Symbol('timed out');

/**
 * One bind's progress, shared by the deadline and the run it races. `signal.aborted` means the
 * deadline won and has reported; `lastOutage` is the outage the run is backing off from or
 * retrying, for the deadline's report.
 */
interface BindRun {
  readonly signal: AbortSignal;
  lastOutage?: Outage;
}

/**
 * Sentry directly rather than services/sentry's addAppBreadcrumb: this module is imported by
 * auth.ts, and services/sentry builds its navigation integration at import time.
 */
function breadcrumb(
  message: string,
  data: Record<string, string | number>,
  level: 'info' | 'warning',
): void {
  Sentry.addBreadcrumb({ category: 'auth', message, level, data });
}

export async function bindMintedSession(
  session: Session | null | undefined,
  evidence: BindEvidence | null,
  site: BindSite,
  timeoutMs: number = BIND_TIMEOUT_MS,
): Promise<BindOutcome> {
  if (!session?.access_token) {
    breadcrumb('bind-session skipped: no session', { site }, 'info');
    return 'skipped';
  }
  const controller = new AbortController();
  const run: BindRun = { signal: controller.signal };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), timeoutMs);
  });
  try {
    const result = await Promise.race([postAndSettle(session, evidence, site, run), deadline]);
    if (result !== TIMED_OUT) return result;
    controller.abort();
    return reportFailure(site, evidence, timeoutTags(run.lastOutage));
  } finally {
    clearTimeout(timer);
  }
}

async function postAndSettle(
  session: Session,
  evidence: BindEvidence | null,
  site: BindSite,
  run: BindRun,
): Promise<BindOutcome> {
  const answer = await postWithRetries(session.access_token, evidence, site, run);
  // The deadline already settled and reported this bind; whatever came back is not counted again.
  if (run.signal.aborted) return 'failed';
  if (isOutage(answer)) return reportFailure(site, evidence, outageTags(answer));
  if (answer.kind === 'ok') return 'done';
  return settleHttp(answer, evidence, site);
}

/**
 * The first answer that is not an outage, or the last outage once the retries run out. Stops at
 * once when the deadline fires, during a request or a backoff; the caller then stays quiet.
 */
async function postWithRetries(
  accessToken: string,
  evidence: BindEvidence | null,
  site: BindSite,
  run: BindRun,
): Promise<Answer> {
  const { signal } = run;
  let answer = await post(accessToken, evidence, signal);
  for (const [index, delayMs] of BIND_RETRY_DELAYS_MS.entries()) {
    if (signal.aborted || !isOutage(answer)) return answer;
    run.lastOutage = answer;
    breadcrumb('bind-session retry', { site, attempt: index + 1, ...outageData(answer) }, 'warning');
    await abortableDelay(delayMs, signal);
    if (signal.aborted) return answer;
    answer = await post(accessToken, evidence, signal);
  }
  return answer;
}

function isOutage(answer: Answer): answer is Outage {
  return answer.kind === 'transport' || (answer.kind === 'http' && answer.status >= 500);
}

/** Breadcrumb data for an outage: the status and fixed-vocabulary code, or the failure kind. */
function outageData(outage: Outage): Record<string, string | number> {
  return outage.kind === 'http' ? { status: outage.status, code: outage.code } : { failure: outage.failure };
}

function outageTags(outage: Outage): Record<string, string> {
  return outage.kind === 'http'
    ? { status: String(outage.status), code: outage.code }
    : { failure: outage.failure };
}

/**
 * The deadline's tags: the outage it cut short, if any, under fixed-vocabulary keys. A transport
 * failure goes under `last_failure` so it cannot overwrite `failure: 'timeout'`.
 */
function timeoutTags(lastOutage: Outage | undefined): Record<string, string> {
  if (!lastOutage) return { failure: 'timeout' };
  return lastOutage.kind === 'http'
    ? { failure: 'timeout', status: String(lastOutage.status), code: lastOutage.code }
    : { failure: 'timeout', last_failure: lastOutage.failure };
}

/** Resolves after `ms`, or as soon as `signal` aborts, whichever is first. */
function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });
}

async function post(accessToken: string, evidence: BindEvidence | null, signal: AbortSignal): Promise<Answer> {
  const body = evidence
    ? { app: BIND_APP, provider: evidence.provider, id_token: evidence.idToken }
    : { app: BIND_APP };
  try {
    const { error } = await supabase.functions.invoke(BIND_SESSION_FUNCTION, {
      body,
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    });
    return error ? await answerFrom(error) : { kind: 'ok' };
  } catch (error) {
    return answerFrom(error);
  }
}

/** A FunctionsHttpError's status and code, or the kind of transport failure. Duck-typed. */
async function answerFrom(error: unknown): Promise<Answer> {
  const context = error instanceof Error && error.name === 'FunctionsHttpError'
    ? (error as Error & { context?: { status?: unknown; json?: () => Promise<unknown> } }).context
    : undefined;
  if (typeof context?.status === 'number') {
    return { kind: 'http', status: context.status, code: await errorCode(context) };
  }
  const name = error instanceof Error ? error.name : '';
  return { kind: 'transport', failure: TRANSPORT_FAILURES.has(name) ? name : 'other' };
}

/** The `error` field of the function's JSON body, from a fixed vocabulary; never echoed raw. */
async function errorCode(response: { json?: () => Promise<unknown> }): Promise<string> {
  let body: unknown;
  try {
    body = await response.json!();
  } catch {
    return 'unreadable';
  }
  const code = typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : undefined;
  return typeof code === 'string' && KNOWN_CODES.has(code) ? code : 'other';
}

function settleHttp(
  answer: { status: number; code: string },
  evidence: BindEvidence | null,
  site: BindSite,
): BindOutcome {
  const { status, code } = answer;
  if (status === 409) {
    // Another app claimed this session first. Settled: a refresh will not add app=goodparts.
    breadcrumb('bind-session conflict', { site, status, code }, 'warning');
    return 'done';
  }
  if (status === 404) {
    breadcrumb('bind-session absent', { site, status }, 'info');
    return 'absent';
  }
  if (status === 401 || (status === 403 && code === 'not_anonymous')) {
    breadcrumb('bind-session skipped', { site, status, code }, 'info');
    return 'skipped';
  }
  Sentry.captureMessage('bind-session refused', {
    level: CONTRACT_BUG_STATUSES.has(status) ? 'error' : 'warning',
    tags: { flow: FLOW, site, provider: providerTag(evidence), status: String(status), code },
  });
  return 'refused';
}

function reportFailure(
  site: BindSite,
  evidence: BindEvidence | null,
  detail: Record<string, string>,
): BindOutcome {
  // A fresh Error: the FunctionsHttpError carries the Response, and a thrown error's message
  // could echo a request.
  Sentry.captureException(new Error('bind-session failed'), {
    tags: { flow: FLOW, site, provider: providerTag(evidence), ...detail },
  });
  return 'failed';
}

function providerTag(evidence: BindEvidence | null): string {
  return evidence?.provider ?? 'none';
}

/** The refresh a 'done' bind owes, until the next store bootstrap starts it; see the header. */
let owedRefresh: { minted: Session; site: BindSite } | null = null;

/**
 * Records the refresh a 'done' bind owes, without starting it; see the header. A newer one replaces
 * an older one: only the newest minted session can still be live. Never throws.
 */
export function oweBoundSessionRefresh(minted: Session, site: BindSite): void {
  owedRefresh = { minted, site };
}

/**
 * Starts the owed refresh, if any, and returns at once. Called by the store's bootstrap once its
 * auth read, launch bind, claim redemption and load have settled. While `isSignInActive()` (the
 * store passes auth.ts's isNativeSignInActive; this module cannot import auth.ts, which imports it)
 * it starts nothing and keeps the owed refresh for the bootstrap that sign-in runs next, unless the
 * sign-in owes a newer one first. A predicate that throws reads as a sign-in running. Never throws.
 */
export function startOwedBoundSessionRefresh(isSignInActive: () => boolean): void {
  const owed = owedRefresh;
  if (!owed) return;
  if (signInRuns(isSignInActive)) {
    breadcrumb('bind-session refresh deferred: sign-in active', { site: owed.site }, 'info');
    return;
  }
  owedRefresh = null;
  void refreshIfStillLive(owed, isSignInActive);
}

function signInRuns(isSignInActive: () => boolean): boolean {
  try {
    return isSignInActive();
  } catch {
    return true;
  }
}

/**
 * Refresh so the hook stamps the claim, only while the live session is still the minted one and no
 * native sign-in has started since the slot was checked. A sign-in that started in that gap gets the
 * refresh back in the slot for its own re-bootstrap, unless it already owes a newer one.
 */
async function refreshIfStillLive(
  owed: { minted: Session; site: BindSite },
  isSignInActive: () => boolean,
): Promise<void> {
  const { minted, site } = owed;
  try {
    const { data, error } = await supabase.auth.getSession();
    const live = error ? null : data.session;
    if (!live || !isSameSession(live, minted)) {
      breadcrumb('bind-session refresh skipped: session changed', { site }, 'info');
      return;
    }
    if (signInRuns(isSignInActive)) {
      if (!owedRefresh) owedRefresh = owed;
      breadcrumb('bind-session refresh deferred: sign-in active', { site }, 'info');
      return;
    }
    const refreshed = await supabase.auth.refreshSession();
    if (refreshed.error) breadcrumb('bind-session refresh failed', { site }, 'warning');
  } catch {
    breadcrumb('bind-session refresh failed', { site }, 'warning');
  }
}

/** Same auth session: by session_id (an auto-refresh rotates the token), else the token itself. */
function isSameSession(a: Session, b: Session): boolean {
  const sessionId = accessTokenClaims(a.access_token)?.sessionId ?? null;
  if (sessionId !== null && sessionId === accessTokenClaims(b.access_token)?.sessionId) return true;
  return a.access_token === b.access_token;
}
