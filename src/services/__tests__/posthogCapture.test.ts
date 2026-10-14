import {
  FORBIDDEN_POSTHOG_PROPERTY_PATTERNS,
  SAFE_POSTHOG_EVENT_NAMES,
  isForbiddenPostHogPropertyKey,
  isSafePostHogEventName,
  sanitizePostHogProperties,
} from '../posthogCapture';

describe('SAFE_POSTHOG_EVENT_NAMES', () => {
  it('pins the locked GoodParts funnel (decisions 030, 039) instead of growing an ad-hoc event list', () => {
    expect(SAFE_POSTHOG_EVENT_NAMES).toEqual([
      'app_opened',
      'onboarding_step_viewed',
      'onboarding_step_completed',
      'onboarding_skipped',
      'onboarding_permission_result',
      'onboarding_exited',
      'onboarding_completed',
      'first_session_started',
      'first_session_completed',
      'paywall_viewed',
      'purchase_started',
      'purchase_completed',
      'purchase_restored',
    ]);
  });
});

describe('sanitizePostHogProperties', () => {
  it('exposes the event-name guard for callers that need a runtime check', () => {
    expect(isSafePostHogEventName('app_opened')).toBe(true);
    expect(isSafePostHogEventName('private journal text')).toBe(false);
  });

  it('returns an empty object when no properties were supplied', () => {
    expect(sanitizePostHogProperties('app_opened', undefined)).toEqual({});
  });

  it('keeps the event’s own keys with values from their enums', () => {
    expect(sanitizePostHogProperties('paywall_viewed', { source: 'trial_gate' })).toEqual({ source: 'trial_gate' });
    expect(
      sanitizePostHogProperties('purchase_completed', {
        product_id: 'com.feelingmindful.goodparts.annual',
        period: 'annual',
      }),
    ).toEqual({ product_id: 'com.feelingmindful.goodparts.annual', period: 'annual' });
  });

  it('drops a key the event does not define, even one another event defines', () => {
    expect(
      sanitizePostHogProperties('purchase_started', {
        product_id: 'other',
        period: 'other',
        source: 'paywall',
        price: 39.99,
        currency: 'USD',
        transactionId: 'GPA.1234',
      }),
    ).toEqual({ product_id: 'other', period: 'other' });
  });

  it('drops a string outside the enum, so no free text gets through', () => {
    expect(sanitizePostHogProperties('first_session_started', { source: 'settings' })).toEqual({});
    expect(
      sanitizePostHogProperties('purchase_restored', { product_id: 'com.example.free_text', period: 'weekly' }),
    ).toEqual({});
  });

  it('drops numbers, booleans, null, objects and arrays', () => {
    for (const value of [7, true, null, { nested: 'journal' }, ['cold_start']]) {
      expect(sanitizePostHogProperties('app_opened', { source: value })).toEqual({});
    }
  });

  it('drops inherited property names', () => {
    expect(sanitizePostHogProperties('app_opened', {
      toString: 'unexpected',
      constructor: 'unexpected',
    } as never)).toEqual({});
  });

  it('refuses transcript or content-bearing keys', () => {
    expect(() =>
      sanitizePostHogProperties('purchase_started', {
        transcript: 'private words',
      }),
    ).toThrow('Forbidden PostHog property keys: transcript');
  });

  it('refuses part and summary aliases even when they are not exact matches', () => {
    expect(() =>
      sanitizePostHogProperties('purchase_started', {
        product_id: 'other',
        partName: 'planner',
        entrySummary: 'never send this',
      }),
    ).toThrow('Forbidden PostHog property keys: entrySummary, partName');
  });

  it('refuses the Sentry scrubber’s content keys as a second list: uid, email, a question', () => {
    expect(() =>
      sanitizePostHogProperties('app_opened', { uid: 'u-1', userEmail: 'a@b.c', question: 'how?' }),
    ).toThrow('Forbidden PostHog property keys: question, uid, userEmail');
  });
});

describe('isForbiddenPostHogPropertyKey', () => {
  it('never refuses a key the taxonomy defines', () => {
    for (const key of ['source', 'product_id', 'period']) expect(isForbiddenPostHogPropertyKey(key)).toBe(false);
  });

  it('refuses a key on either list', () => {
    expect(isForbiddenPostHogPropertyKey('journalText')).toBe(true);
    expect(isForbiddenPostHogPropertyKey('email')).toBe(true);
    expect(isForbiddenPostHogPropertyKey('platform')).toBe(false);
  });
});

describe('FORBIDDEN_POSTHOG_PROPERTY_PATTERNS', () => {
  it('covers the content-bearing keys this ticket is meant to block', () => {
    const blocked = ['transcript', 'journalText', 'entryBody', 'partName', 'reflection', 'summary'];
    for (const key of blocked) {
      expect(FORBIDDEN_POSTHOG_PROPERTY_PATTERNS.some((pattern) => pattern.test(key))).toBe(true);
    }
  });
});
