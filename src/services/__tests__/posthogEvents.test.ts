import {
  FUNNEL_PRODUCT_IDS,
  GOODPARTS_POSTHOG_EVENT_DEFINITIONS,
  SAFE_POSTHOG_EVENT_NAMES,
  SAFE_POSTHOG_PROPERTY_KEYS,
  postHogPropertySchemaForEvent,
} from '../posthogEvents';
import { isContentKey } from '../sentryScrub';

jest.mock('react-native-purchases', () => ({ __esModule: true, default: {}, LOG_LEVEL: {} }));

/** The exact data GoodParts may send PostHog (decision 034). A change here is a decision change. */
const DATA_SENT_TO_POSTHOG = {
  app_opened: { source: ['cold_start', 'resume'] },
  onboarding_completed: {},
  first_session_started: { source: ['journal', 'prompt', 'insight'] },
  first_session_completed: { source: ['journal', 'prompt', 'insight'] },
  paywall_viewed: { source: ['trial_gate', 'settings', 'upgrade_button'] },
  purchase_started: {
    product_id: ['com.feelingmindful.goodparts.annual', 'com.feelingmindful.goodparts.monthly', 'other'],
    period: ['annual', 'monthly', 'other'],
  },
  purchase_completed: {
    product_id: ['com.feelingmindful.goodparts.annual', 'com.feelingmindful.goodparts.monthly', 'other'],
    period: ['annual', 'monthly', 'other'],
  },
  purchase_restored: {
    product_id: ['com.feelingmindful.goodparts.annual', 'com.feelingmindful.goodparts.monthly', 'other'],
    period: ['annual', 'monthly', 'other'],
  },
};

describe('the PostHog taxonomy', () => {
  it('is exactly the eight events, each with exactly its keys and their value domains', () => {
    const actual = Object.fromEntries(
      SAFE_POSTHOG_EVENT_NAMES.map((event) => [
        event,
        Object.fromEntries(
          Object.entries(postHogPropertySchemaForEvent(event)).map(([key, schema]) => [key, [...schema.values]]),
        ),
      ]),
    );
    expect(actual).toEqual(DATA_SENT_TO_POSTHOG);
    expect(Object.keys(GOODPARTS_POSTHOG_EVENT_DEFINITIONS)).toEqual([...SAFE_POSTHOG_EVENT_NAMES]);
  });

  it('gives purchase events only product_id and period', () => {
    for (const event of ['purchase_started', 'purchase_completed', 'purchase_restored'] as const) {
      expect(Object.keys(postHogPropertySchemaForEvent(event))).toEqual(['product_id', 'period']);
    }
  });

  it('names no key, anywhere, that the Sentry content denylist calls content', () => {
    expect(SAFE_POSTHOG_PROPERTY_KEYS).toEqual(['period', 'product_id', 'source']);
    expect(SAFE_POSTHOG_PROPERTY_KEYS.filter(isContentKey)).toEqual([]);
  });

  it('allows only short enum strings as values', () => {
    for (const event of SAFE_POSTHOG_EVENT_NAMES) {
      for (const schema of Object.values(postHogPropertySchemaForEvent(event))) {
        expect(schema.kind).toBe('enum');
        for (const value of schema.values) expect(value).toMatch(/^[a-z_.]{1,48}$/);
      }
    }
  });

  it('names the products RevenueCat sells', () => {
    const { PRODUCT_IDS } = jest.requireActual('../../revenuecat/config') as typeof import('../../revenuecat/config');
    expect(FUNNEL_PRODUCT_IDS).toEqual([PRODUCT_IDS.annual, PRODUCT_IDS.monthly, 'other']);
  });
});
