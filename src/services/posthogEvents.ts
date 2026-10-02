/**
 * The GoodParts PostHog taxonomy: eight funnel events, each with a closed set of property keys
 * whose values are finite enums. Decision 030 set the events; decision 034 (GOO-776) cut the
 * properties to coarse product metadata only. Nothing here describes the person or the account,
 * and nothing is free text, a number or a nested value.
 */
type EnumPropertySchema<T extends readonly string[]> = {
  readonly kind: 'enum';
  readonly values: T;
};

type PostHogPropertySchema = EnumPropertySchema<readonly string[]>;

function enumProperty<const T extends readonly string[]>(values: T): EnumPropertySchema<T> {
  return { kind: 'enum', values };
}

export const SAFE_POSTHOG_EVENT_NAMES = [
  'app_opened',
  'onboarding_completed',
  'first_session_started',
  'first_session_completed',
  'paywall_viewed',
  'purchase_started',
  'purchase_completed',
  'purchase_restored',
] as const;

export type SafePostHogEventName = (typeof SAFE_POSTHOG_EVENT_NAMES)[number];

/**
 * The two GoodParts subscription products, written out rather than imported from
 * `revenuecat/config` so this module stays free of the purchases SDK. posthogEvents.test.ts holds
 * them equal to `PRODUCT_IDS`. Anything else is reported as `other`.
 */
export const FUNNEL_PRODUCT_IDS = [
  'com.feelingmindful.goodparts.annual',
  'com.feelingmindful.goodparts.monthly',
  'other',
] as const;
export const FUNNEL_PERIODS = ['annual', 'monthly', 'other'] as const;
export const SESSION_SOURCES = ['journal', 'prompt', 'insight'] as const;
export const PAYWALL_SOURCES = ['trial_gate', 'settings', 'upgrade_button'] as const;
export const APP_OPENED_SOURCES = ['cold_start', 'resume'] as const;

export type FunnelProductId = (typeof FUNNEL_PRODUCT_IDS)[number];
export type FunnelPeriod = (typeof FUNNEL_PERIODS)[number];
export type SessionSource = (typeof SESSION_SOURCES)[number];
export type PaywallSource = (typeof PAYWALL_SOURCES)[number];

/** Purchase events carry the plan and nothing else: no price, currency, receipt or transaction. */
const PURCHASE_PROPERTIES = {
  product_id: enumProperty(FUNNEL_PRODUCT_IDS),
  period: enumProperty(FUNNEL_PERIODS),
} as const;

export const GOODPARTS_POSTHOG_EVENT_DEFINITIONS = {
  app_opened: {
    when: 'Once per app process at cold start, and on each return from the background.',
    properties: { source: enumProperty(APP_OPENED_SOURCES) },
  },
  onboarding_completed: {
    when: 'Once per install, when onboarding is marked complete.',
    properties: {},
  },
  first_session_started: {
    when: 'Once per install, when the first take after onboarding starts recording.',
    properties: { source: enumProperty(SESSION_SOURCES) },
  },
  first_session_completed: {
    when: 'Once per install, when the first entry after that start is saved.',
    properties: { source: enumProperty(SESSION_SOURCES) },
  },
  paywall_viewed: {
    when: 'Once per showing of the paywall.',
    properties: { source: enumProperty(PAYWALL_SOURCES) },
  },
  purchase_started: {
    when: 'When a purchase tap on the paywall reaches RevenueCat.',
    properties: PURCHASE_PROPERTIES,
  },
  purchase_completed: {
    when: 'When that purchase resolves with the GoodParts Pro entitlement active.',
    properties: PURCHASE_PROPERTIES,
  },
  purchase_restored: {
    when: 'When a restore resolves with the GoodParts Pro entitlement active.',
    properties: PURCHASE_PROPERTIES,
  },
} as const satisfies Record<
  SafePostHogEventName,
  { when: string; properties: Record<string, PostHogPropertySchema> }
>;

type EventDefinitions = typeof GOODPARTS_POSTHOG_EVENT_DEFINITIONS;
type EventPropertySchemas<E extends SafePostHogEventName> = EventDefinitions[E]['properties'];

type PropertyValue<S> = S extends EnumPropertySchema<infer T> ? T[number] : never;

export type SafePostHogPropertyKey = {
  [E in SafePostHogEventName]: keyof EventDefinitions[E]['properties'];
}[SafePostHogEventName];

/** Every property an event defines, each one required: what a call site must pass. */
export type FunnelEventProperties<E extends SafePostHogEventName> = {
  [K in keyof EventPropertySchemas<E> & string]: PropertyValue<EventPropertySchemas<E>[K]>;
};

/** What survives sanitising: any subset of the event's properties. */
export type SafePostHogProperties<E extends SafePostHogEventName = SafePostHogEventName> = Partial<
  FunnelEventProperties<E>
>;

const PROPERTY_KEY_SET = new Set<string>();
for (const event of SAFE_POSTHOG_EVENT_NAMES) {
  for (const key of Object.keys(GOODPARTS_POSTHOG_EVENT_DEFINITIONS[event].properties)) {
    PROPERTY_KEY_SET.add(key);
  }
}

export const SAFE_POSTHOG_PROPERTY_KEYS = [...PROPERTY_KEY_SET].sort() as SafePostHogPropertyKey[];

export function postHogPropertySchemaForEvent<E extends SafePostHogEventName>(
  event: E,
): Readonly<Record<string, PostHogPropertySchema>> {
  return GOODPARTS_POSTHOG_EVENT_DEFINITIONS[event].properties;
}
