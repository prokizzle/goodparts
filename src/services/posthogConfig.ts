import { goodPartsBeforeSend, type BeforeSendEvent } from './posthogBeforeSend';

export interface GoodPartsPostHogEnv {
  apiKey?: string;
  host?: string;
  projectId?: string;
}

/** The device facts the SDK attaches to every event; see minimalAppProperties. */
export interface PostHogAppProperties {
  $os_name?: string | null;
  $app_version?: string | null;
}

export interface GoodPartsPostHogOptions {
  host: string;
  enableSessionReplay: false;
  captureAppLifecycleEvents: false;
  /**
   * PostHog's server-side GeoIP enrichment is on unless this is set: every event would carry a
   * city and coordinates derived from the device's IP. GoodParts never needs location, so it is
   * off in the SDK and, as an owner setting, at the project too (GOO-867).
   */
  disableGeoip: true;
  /** A client is opted out until consent opts it in, so even one built early captures nothing. */
  defaultOptIn: false;
  /** No person profile for anonymous ids, and none of the SDK's default person properties. */
  personProfiles: 'identified_only';
  setDefaultPersonProperties: false;
  /**
   * Feature flags and remote config each send the distinct id to PostHog on their own schedule,
   * consent or not, and `reset()` reloads flags. GoodParts uses neither yet (GOO-774 has to bring
   * consent with it), so both are off at the source.
   */
  preloadFeatureFlags: false;
  disableRemoteFeatureFlags: true;
  disableRemoteConfig: true;
  disableSurveys: true;
  /** Exceptions go to Sentry, scrubbed (GOO-865); PostHog never sees a stack or console line. */
  errorTracking: { autocapture: false };
  capturePushNotificationOpened: false;
  before_send: <T extends BeforeSendEvent>(event: T | null) => T | null;
  customAppProperties: (defaults: PostHogAppProperties) => PostHogAppProperties;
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

/** GeoIP enrichment must stay off: a location is not something GoodParts collects (GOO-867). */
export function assertGeoipDisabled<T extends { disableGeoip?: boolean }>(options: T): T {
  if (options.disableGeoip !== true) {
    throw new Error('PostHog GeoIP enrichment must stay disabled in GoodParts.');
  }
  return options;
}

interface ConsentGateOptions {
  defaultOptIn?: boolean;
  personProfiles?: string;
  setDefaultPersonProperties?: boolean;
  preloadFeatureFlags?: boolean;
  disableRemoteFeatureFlags?: boolean;
  disableRemoteConfig?: boolean;
  disableSurveys?: boolean;
  errorTracking?: { autocapture?: unknown };
  before_send?: unknown;
}

/**
 * The consent gate's config (GOO-776, decision 034): nothing is captured before an opt-in, no
 * person properties, no flag, remote-config or survey traffic, no exception autocapture, and the
 * allowlisting before_send in place. Each failure names the option.
 */
export function assertConsentGated<T extends ConsentGateOptions>(options: T): T {
  const failures = [
    options.defaultOptIn !== false && 'defaultOptIn must be false',
    options.personProfiles !== 'identified_only' && "personProfiles must be 'identified_only'",
    options.setDefaultPersonProperties !== false && 'setDefaultPersonProperties must be false',
    options.preloadFeatureFlags !== false && 'preloadFeatureFlags must be false',
    options.disableRemoteFeatureFlags !== true && 'disableRemoteFeatureFlags must be true',
    options.disableRemoteConfig !== true && 'disableRemoteConfig must be true',
    options.disableSurveys !== true && 'disableSurveys must be true',
    options.errorTracking?.autocapture !== false && 'errorTracking.autocapture must be false',
    options.before_send !== goodPartsBeforeSend && 'before_send must be goodPartsBeforeSend',
  ].filter((failure): failure is string => typeof failure === 'string');
  if (failures.length > 0) {
    throw new Error(`PostHog consent gate misconfigured: ${failures.join('; ')}.`);
  }
  return options;
}

/**
 * The device facts every event would carry, cut to the operating system and the app version.
 * The SDK otherwise adds the device's name (often the owner's own name), model, manufacturer,
 * locale and timezone; before_send drops them too, this keeps them from being read at all.
 */
export function minimalAppProperties(defaults: PostHogAppProperties): PostHogAppProperties {
  return {
    $os_name: defaults.$os_name ?? null,
    $app_version: defaults.$app_version ?? null,
  };
}

export function buildGoodPartsPostHogOptions(host: string): GoodPartsPostHogOptions {
  return assertConsentGated(assertGeoipDisabled(assertReplayDisabled({
    host,
    enableSessionReplay: false as const,
    captureAppLifecycleEvents: false as const,
    disableGeoip: true as const,
    defaultOptIn: false as const,
    personProfiles: 'identified_only' as const,
    setDefaultPersonProperties: false as const,
    preloadFeatureFlags: false as const,
    disableRemoteFeatureFlags: true as const,
    disableRemoteConfig: true as const,
    disableSurveys: true as const,
    errorTracking: { autocapture: false as const },
    capturePushNotificationOpened: false as const,
    before_send: goodPartsBeforeSend,
    customAppProperties: minimalAppProperties,
  })));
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
