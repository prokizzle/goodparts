export interface GoodPartsPostHogEnv {
  apiKey?: string;
  host?: string;
  projectId?: string;
}

export interface GoodPartsPostHogOptions {
  host: string;
  enableSessionReplay: false;
  captureAppLifecycleEvents: false;
  sessionReplayConfig?: undefined;
}

export type PostHogBootstrap =
  | {
      enabled: false;
      reason: 'missing_api_key' | 'missing_host' | 'missing_api_key_and_host';
      projectId: string | undefined;
    }
  | {
      enabled: true;
      apiKey: string;
      projectId: string | undefined;
      options: GoodPartsPostHogOptions;
    };

function trimEnv(value: string | undefined): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function assertReplayDisabled<T extends {
  enableSessionReplay?: boolean;
  captureAppLifecycleEvents?: boolean;
  sessionReplayConfig?: unknown;
}>(options: T): T {
  if (options.enableSessionReplay === true) {
    throw new Error('Session replay must stay disabled in GoodParts.');
  }
  if (options.sessionReplayConfig !== undefined) {
    throw new Error('Session replay config must stay unset in GoodParts.');
  }
  if (options.captureAppLifecycleEvents === true) {
    throw new Error('PostHog lifecycle capture must stay disabled in GoodParts.');
  }
  return options;
}

export function buildGoodPartsPostHogOptions(host: string): GoodPartsPostHogOptions {
  return assertReplayDisabled({
    host,
    enableSessionReplay: false as const,
    captureAppLifecycleEvents: false as const,
  });
}

export function resolvePostHogBootstrap(env: GoodPartsPostHogEnv): PostHogBootstrap {
  const apiKey = trimEnv(env.apiKey);
  const host = trimEnv(env.host);
  const projectId = trimEnv(env.projectId);

  if (!apiKey && !host) {
    return {
      enabled: false,
      reason: 'missing_api_key_and_host',
      projectId,
    };
  }

  if (!apiKey) {
    return {
      enabled: false,
      reason: 'missing_api_key',
      projectId,
    };
  }

  if (!host) {
    return {
      enabled: false,
      reason: 'missing_host',
      projectId,
    };
  }

  return {
    enabled: true,
    apiKey,
    projectId,
    options: buildGoodPartsPostHogOptions(host),
  };
}
