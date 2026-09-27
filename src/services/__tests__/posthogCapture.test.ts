import {
  FORBIDDEN_POSTHOG_PROPERTY_PATTERNS,
  SAFE_POSTHOG_PROPERTY_KEYS,
  sanitizePostHogProperties,
} from '../posthogCapture';

describe('SAFE_POSTHOG_PROPERTY_KEYS', () => {
  it('documents only low-sensitivity operational dimensions', () => {
    expect(SAFE_POSTHOG_PROPERTY_KEYS).toEqual([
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
    ]);
  });
});

describe('sanitizePostHogProperties', () => {
  it('returns an empty object when no properties were supplied', () => {
    expect(sanitizePostHogProperties(undefined)).toEqual({});
  });

  it('keeps only allowlisted primitive values', () => {
    expect(
      sanitizePostHogProperties({
        screen: 'home',
        count: 3,
        flow: 'bootstrap',
        isSignedIn: false,
        isEnabled: 1,
      }),
    ).toEqual({
      count: 3,
      isSignedIn: false,
    });
  });

  it('drops unknown keys and non-primitive values', () => {
    expect(
      sanitizePostHogProperties({
        screen: 'home',
        value: null,
        unexpected: 'ignored',
        count: { nested: true },
        status: ['not', 'primitive'],
      }),
    ).toEqual({ value: null });
  });

  it('refuses transcript or content-bearing keys', () => {
    expect(() =>
      sanitizePostHogProperties({
        screen: 'entry',
        transcript: 'private words',
      }),
    ).toThrow('Forbidden PostHog property keys: transcript');
  });

  it('refuses part and summary aliases even when they are not exact matches', () => {
    expect(() =>
      sanitizePostHogProperties({
        source: 'detail',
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
