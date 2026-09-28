import {
  GOODPARTS_POSTHOG_EVENT_DEFINITIONS,
  SAFE_POSTHOG_EVENT_NAMES,
  SAFE_POSTHOG_PROPERTY_KEYS,
  postHogPropertySchemaForEvent,
  type SafePostHogEventName,
  type SafePostHogProperties,
  type SafePostHogPropertyKey,
} from './posthogEvents';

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

type SafePostHogPropertyValue =
  | string
  | number
  | boolean
  | null;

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

function isSafePostHogPropertyValue(
  event: SafePostHogEventName,
  key: SafePostHogPropertyKey,
  value: unknown,
): value is SafePostHogPropertyValue {
  if (value === null) return true;
  const schema = (postHogPropertySchemaForEvent(event) as Record<
    SafePostHogPropertyKey,
    | { kind: 'boolean' }
    | { kind: 'number' }
    | { kind: 'enum'; values: readonly string[] }
  >)[key];
  if (schema.kind === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (schema.kind === 'boolean') return typeof value === 'boolean';
  return typeof value === 'string' && schema.values.includes(value);
}

function isForbiddenPostHogPropertyKey(key: string): boolean {
  if (SAFE_POSTHOG_PROPERTY_KEYS.includes(key as SafePostHogPropertyKey)) return false;
  return FORBIDDEN_POSTHOG_PROPERTY_PATTERNS.some((pattern) => pattern.test(key));
}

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

  const sanitized: SafePostHogProperties<E> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (
      !Object.prototype.hasOwnProperty.call(GOODPARTS_POSTHOG_EVENT_DEFINITIONS[event].properties, key)
      || !isSafePostHogPropertyValue(event, key as SafePostHogPropertyKey, value)
    ) continue;
    (sanitized as Record<string, SafePostHogPropertyValue>)[key] = value;
  }

  return sanitized;
}
