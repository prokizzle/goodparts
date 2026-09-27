/**
 * The only property keys GoodParts analytics may carry in v1.
 *
 * These are low-sensitivity operational dimensions: where an action happened, whether it
 * succeeded, and small booleans/counters. Anything tied to journal content, detected parts,
 * transcripts, reflections, prompts or free text stays out.
 */
export const SAFE_POSTHOG_PROPERTY_KEYS = [
  'screen',
  'source',
  'surface',
  'flow',
  'action',
  'status',
  'reason',
  'errorCode',
  'network',
  'subscriptionState',
  'trialState',
  'platform',
  'count',
  'value',
  'durationMs',
  'attempt',
  'isAnonymous',
  'isSignedIn',
  'isEnabled',
] as const;

export type SafePostHogPropertyKey = (typeof SAFE_POSTHOG_PROPERTY_KEYS)[number];
export type SafePostHogPropertyValue = number | boolean | null;
type NumericPostHogPropertyKey = 'count' | 'value' | 'durationMs' | 'attempt';
type BooleanPostHogPropertyKey = 'isAnonymous' | 'isSignedIn' | 'isEnabled';
// ponytail: suppress strings until finite per-key enums are approved; add that taxonomy before collecting string dimensions.
export type SafePostHogProperties = Partial<{
  [K in SafePostHogPropertyKey]: K extends NumericPostHogPropertyKey
    ? number | null
    : K extends BooleanPostHogPropertyKey
      ? boolean | null
      : null;
}>;

export const SAFE_POSTHOG_EVENT_NAMES = ['app opened', 'entry screen viewed'] as const;
const SAFE_EVENT_SET = new Set<string>(SAFE_POSTHOG_EVENT_NAMES);

export function isSafePostHogEventName(event: string): boolean {
  return SAFE_EVENT_SET.has(event);
}

const SAFE_KEY_SET = new Set<string>(SAFE_POSTHOG_PROPERTY_KEYS);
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

function isSafePostHogPropertyValue(key: SafePostHogPropertyKey, value: unknown): value is SafePostHogPropertyValue {
  if (value === null) return true;
  if (['count', 'value', 'durationMs', 'attempt'].includes(key)) return typeof value === 'number';
  if (['isAnonymous', 'isSignedIn', 'isEnabled'].includes(key)) return typeof value === 'boolean';
  return false;
}

function isForbiddenPostHogPropertyKey(key: string): boolean {
  if (SAFE_KEY_SET.has(key)) return false;
  return FORBIDDEN_POSTHOG_PROPERTY_PATTERNS.some((pattern) => pattern.test(key));
}

export function sanitizePostHogProperties(
  properties: Record<string, unknown> | undefined,
): SafePostHogProperties {
  if (!properties) return {};

  const forbiddenKeys = Object.keys(properties)
    .filter(isForbiddenPostHogPropertyKey)
    .sort();

  if (forbiddenKeys.length > 0) {
    throw new Error(`Forbidden PostHog property keys: ${forbiddenKeys.join(', ')}`);
  }

  const sanitized: SafePostHogProperties = {};
  for (const [key, value] of Object.entries(properties)) {
    if (!SAFE_KEY_SET.has(key) || !isSafePostHogPropertyValue(key as SafePostHogPropertyKey, value)) continue;
    (sanitized as Record<string, SafePostHogPropertyValue>)[key] = value;
  }

  return sanitized;
}
