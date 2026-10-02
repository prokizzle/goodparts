import {
  GOODPARTS_POSTHOG_EVENT_DEFINITIONS,
  SAFE_POSTHOG_EVENT_NAMES,
  SAFE_POSTHOG_PROPERTY_KEYS,
  postHogPropertySchemaForEvent,
  type SafePostHogEventName,
  type SafePostHogProperties,
  type SafePostHogPropertyKey,
} from './posthogEvents';
import { isContentKey } from './sentryScrub';

export {
  GOODPARTS_POSTHOG_EVENT_DEFINITIONS,
  SAFE_POSTHOG_EVENT_NAMES,
  SAFE_POSTHOG_PROPERTY_KEYS,
};
export type {
  SafePostHogEventName,
  SafePostHogProperties,
  SafePostHogPropertyKey,
};

const SAFE_EVENT_SET = new Set<string>(SAFE_POSTHOG_EVENT_NAMES);
const FORBIDDEN_POSTHOG_PROPERTY_FRAGMENTS = [
  'transcript',
  'journal',
  'entry',
  'content',
  'text',
  'body',
  'summary',
  'reflection',
  'prompt',
  'part',
  'mention',
  'insight',
  'title',
  'audio',
] as const;

export const FORBIDDEN_POSTHOG_PROPERTY_PATTERNS = FORBIDDEN_POSTHOG_PROPERTY_FRAGMENTS.map(
  (fragment) => new RegExp(fragment, 'i'),
);

export function isSafePostHogEventName(event: string): event is SafePostHogEventName {
  return SAFE_EVENT_SET.has(event);
}

/**
 * A key that names content. Two lists, so neither has to be complete: this module's fragments,
 * and the Sentry scrubber's content denylist (GOO-865), which also covers ids such as `uid` and
 * `email`. A key the taxonomy defines is never content (030 vets each one).
 */
export function isForbiddenPostHogPropertyKey(key: string): boolean {
  if (SAFE_POSTHOG_PROPERTY_KEYS.includes(key as SafePostHogPropertyKey)) return false;
  return FORBIDDEN_POSTHOG_PROPERTY_PATTERNS.some((pattern) => pattern.test(key)) || isContentKey(key);
}

/** Only a string from the event's enum for that key: no numbers, booleans, objects or arrays. */
function isAllowedValue(event: SafePostHogEventName, key: string, value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const schema = postHogPropertySchemaForEvent(event)[key];
  return schema.values.includes(value);
}

/**
 * The properties of `event` that may be sent. A content key throws, so the capture is refused
 * outright; a key the event does not define, or a value outside its enum, is dropped.
 */
export function sanitizePostHogProperties<E extends SafePostHogEventName>(
  event: E,
  properties: Record<string, unknown> | undefined,
): SafePostHogProperties<E> {
  if (!properties) return {};

  const forbiddenKeys = Object.keys(properties)
    .filter(isForbiddenPostHogPropertyKey)
    .sort();

  if (forbiddenKeys.length > 0) {
    throw new Error(`Forbidden PostHog property keys: ${forbiddenKeys.join(', ')}`);
  }

  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (
      !Object.prototype.hasOwnProperty.call(GOODPARTS_POSTHOG_EVENT_DEFINITIONS[event].properties, key)
      || !isAllowedValue(event, key, value)
    ) continue;
    sanitized[key] = value;
  }

  return sanitized as SafePostHogProperties<E>;
}
