import {
  FUNNEL_PRODUCT_IDS,
  ONBOARDING_PERMISSIONS,
  ONBOARDING_STEPS,
  GOODPARTS_POSTHOG_EVENT_DEFINITIONS,
  SAFE_POSTHOG_EVENT_NAMES,
  SAFE_POSTHOG_PROPERTY_KEYS,
  postHogPropertySchemaForEvent,
} from '../posthogEvents';
import { isContentKey } from '../sentryScrub';

jest.mock('react-native-purchases', () => ({ __esModule: true, default: {}, LOG_LEVEL: {} }));

/** The onboarding steps, by place in the flow (decision 039). */
const STEPS = ['welcome', 'collection_consent', 'analytics_consent', 'ifs_intro', 'how_it_works', 'permissions', 'first_part', 'focus', 'first_recording'];

/**
 * The exact data GoodParts may send PostHog (decisions 034 and 039). A change here is a decision
 * change, and a new analytics disclosure version.
 */
const DATA_SENT_TO_POSTHOG = {
  app_opened: { source: ['cold_start', 'resume'] },
  onboarding_step_viewed: { step: STEPS },
  onboarding_step_completed: { step: STEPS },
  onboarding_skipped: { at_step: STEPS },
  onboarding_permission_result: {
    permission: ['microphone', 'notifications', 'app_lock'],
    result: ['granted', 'denied', 'unavailable', 'failed', 'dismissed'],
  },
  onboarding_exited: { at_step: STEPS },
  onboarding_completed: {},
  first_session_started: { source: ['journal', 'prompt', 'insight'] },
  first_session_completed: { source: ['journal', 'prompt', 'insight'] },
  paywall_viewed: { source: ['trial_gate', 'settings', 'upgrade_button'] },
  purchase_started: {
    product_id: [
      'com.feelingmindful.goodparts.annual',
      'com.feelingmindful.goodparts.monthly',
      'goodparts_pro.annual',
      'goodparts_pro.monthly',
      'other',
    ],
    period: ['annual', 'monthly', 'other'],
  },
  purchase_completed: {
    product_id: [
      'com.feelingmindful.goodparts.annual',
      'com.feelingmindful.goodparts.monthly',
      'goodparts_pro.annual',
      'goodparts_pro.monthly',
      'other',
    ],
    period: ['annual', 'monthly', 'other'],
  },
  purchase_restored: {
    product_id: [
      'com.feelingmindful.goodparts.annual',
      'com.feelingmindful.goodparts.monthly',
      'goodparts_pro.annual',
      'goodparts_pro.monthly',
      'other',
    ],
    period: ['annual', 'monthly', 'other'],
  },
};

describe('the PostHog taxonomy', () => {
  it('is exactly the thirteen events, each with exactly its keys and their value domains', () => {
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
    expect(SAFE_POSTHOG_PROPERTY_KEYS).toEqual(['at_step', 'period', 'permission', 'product_id', 'result', 'source', 'step']);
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

  it('names the onboarding steps the flow has, in its order', () => {
    const { ONBOARDING_STEP_KEYS } = jest.requireActual(
      '../../components/onboarding/onboardingStepCopy',
    ) as typeof import('../../components/onboarding/onboardingStepCopy');
    expect(ONBOARDING_STEPS).toEqual(ONBOARDING_STEP_KEYS);
  });

  it('names the onboarding permission rows in the order the permissions step lists them', () => {
    const { permissionItems } = jest.requireActual(
      '../../components/onboarding/onboardingStepCopy',
    ) as typeof import('../../components/onboarding/onboardingStepCopy');
    expect(permissionItems('ios').map((item) => item.icon)).toEqual(['mic', 'bell', 'lock']);
    expect(ONBOARDING_PERMISSIONS).toEqual(['microphone', 'notifications', 'app_lock']);
  });

  it('names the products RevenueCat sells', () => {
    const { ANDROID_PRODUCT_IDS, IOS_PRODUCT_IDS } = jest.requireActual(
      '../../revenuecat/productIds',
    ) as typeof import('../../revenuecat/productIds');
    expect(FUNNEL_PRODUCT_IDS).toEqual([
      IOS_PRODUCT_IDS.annual,
      IOS_PRODUCT_IDS.monthly,
      // A Play id's `:` is reported as `.`: enum values are [a-z_.].
      ANDROID_PRODUCT_IDS.annual.replace(':', '.'),
      ANDROID_PRODUCT_IDS.monthly.replace(':', '.'),
      'other',
    ]);
  });
});
