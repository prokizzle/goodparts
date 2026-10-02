/**
 * The last check before the PostHog SDK queues an event (its `before_send` hook, GOO-776).
 *
 * Every event the SDK would send passes through here, including the ones it builds itself. Only
 * the eight funnel events and the two identity events the SDK needs (`$identify`,
 * `$create_alias`) survive. Each keeps only its own taxonomy keys plus the few the SDK needs to
 * ingest it; everything else the SDK adds (device model and name, locale, timezone, screen size,
 * session id, any `$ip`) is dropped, and person properties (`$set`, `$set_once`) never leave.
 */
import {
  GOODPARTS_POSTHOG_EVENT_DEFINITIONS,
  SAFE_POSTHOG_EVENT_NAMES,
  type SafePostHogEventName,
} from './posthogEvents';

/** The shape of the SDK's `CaptureEvent`, kept local so this module stays pure. */
export interface BeforeSendEvent {
  uuid?: string;
  event: string;
  properties?: Record<string, unknown>;
  $set?: Record<string, unknown>;
  $set_once?: Record<string, unknown>;
  timestamp?: Date;
}

const IDENTITY_EVENT_KEYS: Readonly<Record<string, readonly string[]>> = {
  // The anonymous id identify() links from.
  $identify: ['$anon_distinct_id'],
  // alias() sends the id being aliased under `alias`, and its own id under `distinct_id`.
  $create_alias: ['alias'],
};

/**
 * What the SDK needs on every event: the project token, the id, the library, whether the event
 * may touch a person profile (identified-only, decision 032), and the GeoIP opt-out, without
 * which PostHog would derive a location server-side. `$os_name` and `$app_version` are the only
 * device facts kept.
 */
export const POSTHOG_SDK_PROPERTY_KEYS = [
  'token',
  'distinct_id',
  '$lib',
  '$lib_version',
  '$process_person_profile',
  '$geoip_disable',
  '$os_name',
  '$app_version',
] as const;

const SDK_KEYS = new Set<string>(POSTHOG_SDK_PROPERTY_KEYS);
const FUNNEL_EVENTS = new Set<string>(SAFE_POSTHOG_EVENT_NAMES);

function allowedKeysFor(event: string): ReadonlySet<string> | null {
  if (FUNNEL_EVENTS.has(event)) {
    return new Set(Object.keys(GOODPARTS_POSTHOG_EVENT_DEFINITIONS[event as SafePostHogEventName].properties));
  }
  // Own keys only: `toString` and the rest of Object.prototype are not identity events.
  if (!Object.prototype.hasOwnProperty.call(IDENTITY_EVENT_KEYS, event)) return null;
  return new Set(IDENTITY_EVENT_KEYS[event]);
}

/** The event to queue, cut to its allowlist, or null to drop it. Pure; never throws. */
export function goodPartsBeforeSend<T extends BeforeSendEvent>(event: T | null): T | null {
  if (!event) return null;
  const allowed = allowedKeysFor(event.event);
  if (!allowed) return null;

  const properties: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(event.properties ?? {})) {
    if (SDK_KEYS.has(key) || allowed.has(key)) properties[key] = value;
  }
  return { ...event, properties, $set: undefined, $set_once: undefined };
}
