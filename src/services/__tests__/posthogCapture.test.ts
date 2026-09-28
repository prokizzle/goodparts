import {
  FORBIDDEN_POSTHOG_PROPERTY_PATTERNS,
  SAFE_POSTHOG_EVENT_NAMES,
  isSafePostHogEventName,
  sanitizePostHogProperties,
} from '../posthogCapture';

describe('SAFE_POSTHOG_EVENT_NAMES', () => {
  it('pins the locked GoodParts v1 funnel instead of growing an ad-hoc event list', () => {
    expect(SAFE_POSTHOG_EVENT_NAMES).toEqual([
      'app_opened',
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

  it('keeps only the approved keys and finite values for the given event', () => {
    expect(
      sanitizePostHogProperties('paywall_viewed', {
        source: 'trial_gate',
        trialState: 'trial_exhausted',
        subscriptionState: 'free',
        isSignedIn: false,
      }),
    ).toEqual({
      source: 'trial_gate',
      trialState: 'trial_exhausted',
      subscriptionState: 'free',
      isSignedIn: false,
    });
  });

  it('drops properties that are not approved for the event or whose values are outside the finite enum', () => {
    expect(
      sanitizePostHogProperties('first_session_completed', {
        durationMs: 42,
        source: 'settings',
        trialState: 'trial_exhausted',
        unexpected: 'ignored',
      }),
    ).toEqual({ durationMs: 42 });
  });

  it('keeps null for approved properties and drops values with the wrong primitive type', () => {
    expect(
      sanitizePostHogProperties('first_session_completed', {
        durationMs: null,
        isAnonymous: 1,
        source: 'journal',
      } as never),
    ).toEqual({
      durationMs: null,
      source: 'journal',
    });
  });

  it('drops enum strings that are outside the approved set for the event', () => {
    expect(
      sanitizePostHogProperties('purchase_completed', {
        source: 'settings',
        subscriptionState: 'free',
      } as never),
    ).toEqual({});
  });

  it('drops enum properties when the caller passes a non-string value', () => {
    expect(
      sanitizePostHogProperties('purchase_completed', {
        source: 7,
      } as never),
    ).toEqual({});
  });

  it('drops non-finite numbers and inherited property names', () => {
    expect(sanitizePostHogProperties('first_session_completed', {
      durationMs: Number.NaN,
      source: 'journal',
    } as never)).toEqual({ source: 'journal' });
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
        source: 'paywall',
        partName: 'planner',
        entrySummary: 'never send this',
      }),
    ).toThrow('Forbidden PostHog property keys: entrySummary, partName');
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
