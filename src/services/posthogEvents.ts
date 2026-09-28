type BooleanPropertySchema = { readonly kind: 'boolean' };
type NumberPropertySchema = { readonly kind: 'number' };
type EnumPropertySchema<T extends readonly string[]> = {
  readonly kind: 'enum';
  readonly values: T;
};

type PostHogPropertySchema =
  | BooleanPropertySchema
  | NumberPropertySchema
  | EnumPropertySchema<readonly string[]>;

const BOOLEAN_PROPERTY = { kind: 'boolean' } as const;
const NUMBER_PROPERTY = { kind: 'number' } as const;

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

export const GOODPARTS_POSTHOG_EVENT_DEFINITIONS = {
  app_opened: {
    when: 'Capture when GoodParts counts an app open for the v1 funnel.',
    properties: {
      source: enumProperty(['cold_start', 'resume'] as const),
      isAnonymous: BOOLEAN_PROPERTY,
      isSignedIn: BOOLEAN_PROPERTY,
    },
  },
  onboarding_completed: {
    when: 'Capture when onboarding finishes and the app is ready for a first journal session.',
    properties: {
      isAnonymous: BOOLEAN_PROPERTY,
      isSignedIn: BOOLEAN_PROPERTY,
    },
  },
  first_session_started: {
    when: 'Capture when the user starts their first journal session after onboarding.',
    properties: {
      source: enumProperty(['journal', 'prompt', 'insight'] as const),
      isAnonymous: BOOLEAN_PROPERTY,
      isSignedIn: BOOLEAN_PROPERTY,
    },
  },
  first_session_completed: {
    when: 'Capture when that first journal session is saved or submitted successfully.',
    properties: {
      source: enumProperty(['journal', 'prompt', 'insight'] as const),
      durationMs: NUMBER_PROPERTY,
      isAnonymous: BOOLEAN_PROPERTY,
      isSignedIn: BOOLEAN_PROPERTY,
    },
  },
  paywall_viewed: {
    when: 'Capture when the upgrade/paywall UI becomes visible.',
    properties: {
      source: enumProperty(['trial_gate', 'settings'] as const),
      trialState: enumProperty(['trial_available', 'trial_exhausted', 'unknown'] as const),
      subscriptionState: enumProperty(['free', 'active', 'grace', 'unknown'] as const),
      isSignedIn: BOOLEAN_PROPERTY,
    },
  },
  purchase_started: {
    when: 'Capture when the user begins a RevenueCat-backed purchase from the paywall.',
    properties: {
      source: enumProperty(['paywall'] as const),
      subscriptionState: enumProperty(['free', 'active', 'grace', 'unknown'] as const),
    },
  },
  purchase_completed: {
    when: 'Capture when RevenueCat returns an active entitlement after a purchase.',
    properties: {
      source: enumProperty(['paywall'] as const),
      subscriptionState: enumProperty(['active', 'grace'] as const),
    },
  },
  purchase_restored: {
    when: 'Capture when RevenueCat restore returns an active entitlement.',
    properties: {
      source: enumProperty(['paywall', 'settings'] as const),
      subscriptionState: enumProperty(['active', 'grace'] as const),
    },
  },
} as const satisfies Record<
  SafePostHogEventName,
  { when: string; properties: Record<string, PostHogPropertySchema> }
>;

type EventDefinitions = typeof GOODPARTS_POSTHOG_EVENT_DEFINITIONS;
type EventPropertySchemas<E extends SafePostHogEventName> = EventDefinitions[E]['properties'];

type PropertyValue<S extends PostHogPropertySchema> =
  S extends BooleanPropertySchema
    ? boolean | null
    : S extends NumberPropertySchema
      ? number | null
      : S extends EnumPropertySchema<infer T>
        ? T[number] | null
        : never;

export type SafePostHogPropertyKey = {
  [E in SafePostHogEventName]: keyof EventDefinitions[E]['properties'];
}[SafePostHogEventName];

export type SafePostHogProperties<E extends SafePostHogEventName = SafePostHogEventName> = Partial<{
  [K in keyof EventPropertySchemas<E> & string]: PropertyValue<
    Extract<EventPropertySchemas<E>[K], PostHogPropertySchema>
  >;
}>;

const PROPERTY_KEY_SET = new Set<string>();
for (const event of SAFE_POSTHOG_EVENT_NAMES) {
  for (const key of Object.keys(GOODPARTS_POSTHOG_EVENT_DEFINITIONS[event].properties)) {
    PROPERTY_KEY_SET.add(key);
  }
}

export const SAFE_POSTHOG_PROPERTY_KEYS = [...PROPERTY_KEY_SET].sort() as SafePostHogPropertyKey[];

export function postHogPropertySchemaForEvent<E extends SafePostHogEventName>(
  event: E,
): EventPropertySchemas<E> {
  return GOODPARTS_POSTHOG_EVENT_DEFINITIONS[event].properties;
}
