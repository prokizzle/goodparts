import PostHog from 'posthog-react-native';
import { syncPostHogIdentity } from './posthogIdentity';
import { isSafePostHogEventName, sanitizePostHogProperties } from './posthogCapture';
import type { SafePostHogEventName, SafePostHogProperties } from './posthogCapture';
import { type GoodPartsPostHogEnv, resolvePostHogBootstrap } from './posthogConfig';

interface PostHogCaptureClient {
  capture: (event: string, properties?: SafePostHogProperties) => void;
  identify: (distinctId?: string) => void;
  alias: (alias: string) => void;
  reset: () => void;
  getDistinctId: () => string;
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

export function syncGoodPartsPostHogUser(appUserId: string | null, aliasPrevious = false): boolean {
  if (!client) return false;

  try {
    syncPostHogIdentity(client, appUserId, aliasPrevious);
    return true;
  } catch {
    return false;
  }
}
