import PostHog from 'posthog-react-native';
import { setAnalyticsConsentSink, type AnalyticsConsentScope } from './analyticsConsent';
import type { AnalyticsConsentState } from './analyticsConsentState';
import { syncPostHogIdentity, type PostHogIdentityClient } from './posthogIdentity';
import { dropPostHogQueues } from './posthogQueues';
import { isSafePostHogEventName, sanitizePostHogProperties } from './posthogCapture';
import type { SafePostHogEventName, SafePostHogProperties } from './posthogCapture';
import { type GoodPartsPostHogEnv, type PostHogBootstrap, resolvePostHogBootstrap } from './posthogConfig';
import { runsOnTestLab } from './testLab';

interface PostHogCaptureClient extends PostHogIdentityClient {
  capture: (event: string, properties?: SafePostHogProperties) => void;
  flush: () => Promise<void>;
  optIn: () => Promise<void>;
  optOut: () => Promise<void>;
  /** Resolves once the SDK has loaded its persisted storage. */
  ready: () => Promise<void>;
  setPersistedProperty: (key: never, value: null) => void;
}

/**
 * The consent gate (GOO-776, decision 034). No client exists until analytics consent is
 * `granted`: before that there is nothing to make a network call or hold a queue. Once built, the
 * client stays, opted in or out with the consent state, because a second client would share the
 * first one's storage. Nothing is captured until the account's identify has landed, so no event is
 * ever filed under an anonymous id.
 */
let bootstrap: PostHogBootstrap | null = null;
let client: PostHogCaptureClient | null = null;
let consent: AnalyticsConsentState = 'none';
/** The uid the provider last asked PostHog to follow; identified once consent allows. */
let wantedUid: string | null = null;
/**
 * The account the consent state belongs to. Undefined until a scope names one, which only a direct
 * caller that already follows the provider's account omits.
 */
let consentAccount: string | null | undefined;
/** The current client identity is the wanted account's analytics id. */
let identified = false;
/** Told each time captures open: an identify has landed under consent. */
let captureOpenListeners: readonly (() => void)[] = [];

/** Required when used, not at import: it pulls in the Supabase client (consentLedger's pattern). */
function analyticsIdentity(): typeof import('./analyticsIdentity') {
  return require('./analyticsIdentity') as typeof import('./analyticsIdentity');
}

function posthogEnvFromProcess(): GoodPartsPostHogEnv {
  return {
    apiKey: process.env.EXPO_PUBLIC_POSTHOG_API_KEY,
    host: process.env.EXPO_PUBLIC_POSTHOG_HOST,
    projectId: process.env.EXPO_PUBLIC_POSTHOG_PROJECT_ID,
  };
}

/**
 * Reads the PostHog env once, at cold start. Builds nothing: the client is built when consent is
 * granted (applyAnalyticsConsent). Returns whether PostHog is configured at all.
 */
export function configurePostHog(env: GoodPartsPostHogEnv = posthogEnvFromProcess()): boolean {
  if (!bootstrap) bootstrap = resolvePostHogBootstrap(env);
  return bootstrap.enabled;
}

function ensureClient(): PostHogCaptureClient | null {
  if (client) return client;
  // A grant that beats RootLayout's configure call still gets its client.
  if (!bootstrap) configurePostHog();
  if (!bootstrap?.enabled) return null;
  // goodparts-p71g: Play's pre-launch robots are not people, so Test Lab never gets a client.
  if (runsOnTestLab()) return null;
  client = new PostHog(bootstrap.apiKey, bootstrap.options) as unknown as PostHogCaptureClient;
  return client;
}

function settle(result: () => Promise<void>): void {
  try {
    void result().catch(() => {});
  } catch {
    // An SDK that throws synchronously leaves the state it had; the gate below still holds.
  }
}

/**
 * Matches the SDK's opt state to consent. `reset()` clears the persisted opt-in, which then falls
 * back to `defaultOptIn: false`, so every reset is followed by this.
 */
function applyOptState(current: PostHogCaptureClient): void {
  settle(consent === 'granted' ? () => current.optIn() : () => current.optOut());
}

/** The client as posthogIdentity drives it: a reset there restores the opt state at once. */
function identityClient(current: PostHogCaptureClient): PostHogIdentityClient {
  return {
    getDistinctId: () => current.getDistinctId(),
    alias: (id) => current.alias(id),
    identify: (id) => current.identify(id),
    reset: () => {
      current.reset();
      applyOptState(current);
    },
  };
}

/** Whether a capture may be sent right now. */
function captureOpen(): boolean {
  return client !== null && consent === 'granted' && identified;
}

/** Whether a capture sent now would go out: consent granted and the account's identify landed. */
export function isPostHogCaptureOpen(): boolean {
  return captureOpen();
}

/**
 * Called each time captures open (an identify lands under consent), so a moment that happened
 * before the identify, such as the cold start, can be counted once it can be sent. Returns the
 * unsubscribe.
 */
export function onPostHogCaptureOpen(listener: () => void): () => void {
  captureOpenListeners = [...captureOpenListeners, listener];
  return () => {
    captureOpenListeners = captureOpenListeners.filter((candidate) => candidate !== listener);
  };
}

function announceCaptureOpen(): void {
  for (const listener of captureOpenListeners) {
    try {
      listener();
    } catch {
      // One listener's failure must not keep the others from hearing it.
    }
  }
}

/** Whether the consent state allows identifying `uid`: it belongs to that account. */
function consentCovers(uid: string): boolean {
  return consent === 'granted' && (consentAccount === undefined || consentAccount === uid);
}

export function captureGoodPartsMetric(
  event: SafePostHogEventName | string,
  properties?: SafePostHogProperties | Record<string, unknown>,
): boolean {
  if (!captureOpen() || !client) return false;
  if (!isSafePostHogEventName(event)) return false;

  try {
    const safeProperties = sanitizePostHogProperties(event, properties);
    client.capture(event, Object.keys(safeProperties).length > 0 ? safeProperties : undefined);
    return true;
  } catch {
    return false;
  }
}

/**
 * Identity changes run one at a time, in the order the provider asked for them: each maps its uid
 * to the account's analytics id (an RPC) before touching the SDK, and an alias chain only means
 * anything if its steps land in order. A reset bumps the generation, which drops every identify
 * queued before it, so a slow lookup cannot re-identify an account the app has already left.
 */
let identityQueue: Promise<void> = Promise.resolve();
let identityGeneration = 0;

/** Bound on the pre-deletion flush: account deletion must never wait on analytics. */
export const POSTHOG_FLUSH_TIMEOUT_MS = 2_000;

function resetIdentity(current: PostHogCaptureClient): boolean {
  identityGeneration += 1;
  identified = false;
  try {
    syncPostHogIdentity(identityClient(current), null);
    return true;
  } catch {
    return false;
  }
}

function enqueueIdentify(appUserId: string, aliasPrevious: boolean): void {
  const generation = identityGeneration;
  identified = false;
  identityQueue = identityQueue
    .then(async () => {
      const analyticsId = await analyticsIdentity().resolveAnalyticsId(appUserId);
      if (!analyticsId || !client || generation !== identityGeneration || !consentCovers(appUserId)) return;
      syncPostHogIdentity(identityClient(client), analyticsId, aliasPrevious);
      identified = true;
      announceCaptureOpen();
    })
    .catch(() => {});
}

/**
 * Align PostHog with the journal account. `appUserId` is the uid; what PostHog receives is that
 * account's analytics id, never the uid (GOO-867). The uid is remembered whatever the consent, so
 * a later grant identifies the right account. A reset (null) is applied at once. An identify is
 * queued only while consent covers the account; a failed lookup leaves captures closed. Returns
 * false only when the SDK failed a reset. With no client there is nothing under any id to reset
 * or alias, so that is a success: a false would make the provider skip a later claim's alias.
 */
export function syncGoodPartsPostHogUser(appUserId: string | null, aliasPrevious = false): boolean {
  wantedUid = appUserId;
  if (!client) return true;
  if (appUserId === null) return resetIdentity(client);
  if (consentCovers(appUserId)) enqueueIdentify(appUserId, aliasPrevious);
  return true;
}

/** Resolves once every identity change queued so far has been applied or dropped. */
export function postHogIdentitySettled(): Promise<void> {
  return identityQueue;
}

/**
 * A withdrawal or decline seen by a process that never built a client: an earlier, granted
 * process may have left a send queue and an identity in the SDK's storage, and a later grant
 * would load and send them. Build the client opted out only to empty both. Runs on the identity
 * queue, after the SDK has loaded its storage (an earlier write would be overwritten by the load),
 * and before any identify queued after it.
 */
function purgePersistedState(current: PostHogCaptureClient): void {
  identityQueue = identityQueue
    .then(async () => {
      await current.ready();
      dropPostHogQueues(current);
      syncPostHogIdentity(identityClient(current), null);
    })
    .catch(() => {});
}

/**
 * Applies the account's analytics consent (analyticsConsent.ts calls this on every change, with
 * the account it belongs to).
 *
 * - `granted`: build the client if needed, opt in, and identify the wanted account if the consent
 *   is that account's. Nothing was captured under the anonymous id, so there is nothing to alias.
 * - a transient `none` (the ledger could not be read): opt out and stop capturing, but keep the
 *   identity and the queue, which hold only what consent allowed.
 * - anything else: if a client exists, opt out, reset (dropping any identify in flight) and empty
 *   the persisted send queues, which `reset()` keeps. With no client, a withdrawal or decline
 *   still empties what an earlier process persisted; `none` has nothing to undo.
 */
export function applyAnalyticsConsent(
  next: AnalyticsConsentState,
  scope: Partial<AnalyticsConsentScope> = {},
): void {
  consent = next;
  consentAccount = scope.account;
  if (next === 'granted') {
    const current = ensureClient();
    if (!current) return;
    applyOptState(current);
    if (wantedUid !== null && consentCovers(wantedUid)) enqueueIdentify(wantedUid, false);
    return;
  }
  identityGeneration += 1;
  identified = false;
  if (scope.transient === true) {
    if (client) applyOptState(client);
    return;
  }
  if (!client) {
    if (next === 'none') return;
    const current = ensureClient();
    if (!current) return;
    applyOptState(current);
    purgePersistedState(current);
    return;
  }
  applyOptState(client);
  resetIdentity(client);
  dropPostHogQueues(client);
}

/**
 * Before an account deletion: try to send what is queued under the account's analytics id, then
 * drop the identity, every cached mapping and whatever the flush did not send, so nothing can
 * recreate the person the deletion drain is about to erase. Bounded and never throws.
 */
export async function flushAndResetPostHog(): Promise<void> {
  analyticsIdentity().clearAnalyticsIdentityCache();
  if (!client) return;
  // Before the flush, not only at the reset after it: the flush sends the batch it snapshots when
  // it starts, so an identify still waiting on its lookup would land behind that snapshot and
  // stay queued under the deleted account's id.
  identityGeneration += 1;
  identified = false;
  const current = client;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      current.flush(),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, POSTHOG_FLUSH_TIMEOUT_MS);
      }),
    ]);
  } catch {
    // Best-effort: an unsent batch is dropped below rather than sent later.
  } finally {
    clearTimeout(timer);
  }
  resetIdentity(current);
  // reset() keeps the persisted send queues (posthogQueues.ts). Left there, a batch the bounded
  // flush did not get out goes on the next flush, hours or days later, and recreates the person
  // the drain erased after its settle window.
  dropPostHogQueues(current);
}

// Every consent change reaches PostHog before any listener hears of it (analyticsConsent.ts).
setAnalyticsConsentSink(applyAnalyticsConsent);
