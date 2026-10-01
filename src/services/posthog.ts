import PostHog from 'posthog-react-native';
import { clearAnalyticsIdentityCache, resolveAnalyticsId } from './analyticsIdentity';
import { syncPostHogIdentity } from './posthogIdentity';
import { dropPostHogQueues } from './posthogQueues';
import { isSafePostHogEventName, sanitizePostHogProperties } from './posthogCapture';
import type { SafePostHogEventName, SafePostHogProperties } from './posthogCapture';
import { type GoodPartsPostHogEnv, resolvePostHogBootstrap } from './posthogConfig';

interface PostHogCaptureClient {
  capture: (event: string, properties?: SafePostHogProperties) => void;
  identify: (distinctId?: string) => void;
  alias: (alias: string) => void;
  reset: () => void;
  getDistinctId: () => string;
  flush: () => Promise<void>;
  setPersistedProperty: (key: never, value: null) => void;
}

let configured = false;
let client: PostHogCaptureClient | null = null;

function posthogEnvFromProcess(): GoodPartsPostHogEnv {
  return {
    apiKey: process.env.EXPO_PUBLIC_POSTHOG_API_KEY,
    host: process.env.EXPO_PUBLIC_POSTHOG_HOST,
    projectId: process.env.EXPO_PUBLIC_POSTHOG_PROJECT_ID,
  };
}

export function configurePostHog(
  env: GoodPartsPostHogEnv = posthogEnvFromProcess(),
): PostHogCaptureClient | null {
  if (configured) return client;

  configured = true;
  const bootstrap = resolvePostHogBootstrap(env);
  if (!bootstrap.enabled) return null;

  client = new PostHog(bootstrap.apiKey, bootstrap.options);
  return client;
}

export function captureGoodPartsMetric(
  event: SafePostHogEventName | string,
  properties?: SafePostHogProperties | Record<string, unknown>,
): boolean {
  if (!client) return false;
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
  try {
    syncPostHogIdentity(current, null);
    return true;
  } catch {
    return false;
  }
}

/**
 * Align PostHog with the journal account. `appUserId` is the uid; what PostHog receives is that
 * account's analytics id, never the uid (GOO-867). A reset (null) is applied at once. An identify
 * is queued, and returns true once queued: a failed lookup leaves PostHog on its anonymous id.
 */
export function syncGoodPartsPostHogUser(appUserId: string | null, aliasPrevious = false): boolean {
  if (!client) return false;
  if (appUserId === null) return resetIdentity(client);

  const generation = identityGeneration;
  identityQueue = identityQueue
    .then(async () => {
      const analyticsId = await resolveAnalyticsId(appUserId);
      if (!analyticsId || !client || generation !== identityGeneration) return;
      syncPostHogIdentity(client, analyticsId, aliasPrevious);
    })
    .catch(() => {});
  return true;
}

/** Resolves once every identity change queued so far has been applied or dropped. */
export function postHogIdentitySettled(): Promise<void> {
  return identityQueue;
}

/**
 * Before an account deletion: try to send what is queued under the account's analytics id, then
 * drop the identity, every cached mapping and whatever the flush did not send, so nothing can
 * recreate the person the deletion drain is about to erase. Bounded and never throws.
 */
export async function flushAndResetPostHog(): Promise<void> {
  clearAnalyticsIdentityCache();
  if (!client) return;
  // Before the flush, not only at the reset after it: the flush sends the batch it snapshots when
  // it starts, so an identify still waiting on its lookup would land behind that snapshot and
  // stay queued under the deleted account's id.
  identityGeneration += 1;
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
