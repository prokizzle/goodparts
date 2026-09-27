import PostHog from 'posthog-react-native';
import type { SafePostHogProperties } from './posthogCapture';
import { isSafePostHogEventName, sanitizePostHogProperties } from './posthogCapture';
import { type GoodPartsPostHogEnv, resolvePostHogBootstrap } from './posthogConfig';

interface PostHogCaptureClient {
  capture: (event: string, properties?: SafePostHogProperties) => void;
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
  event: string,
  properties?: SafePostHogProperties | Record<string, unknown>,
): boolean {
  if (!client) return false;
  if (!isSafePostHogEventName(event)) return false;

  try {
    const safeProperties = sanitizePostHogProperties(properties);
    client.capture(event, Object.keys(safeProperties).length > 0 ? safeProperties : undefined);
    return true;
  } catch {
    return false;
  }
}
