import { isTrialBlocked, isTrialExhaustedError, isExpectedGateRejection, TRIAL_LIMIT } from '../trial';

describe('isTrialBlocked', () => {
  it('never blocks a subscriber, regardless of usage', () => {
    expect(isTrialBlocked(99, true)).toBe(false);
    expect(isTrialBlocked(0, true)).toBe(false);
  });

  it('blocks a free user at or over the limit', () => {
    expect(isTrialBlocked(TRIAL_LIMIT, false)).toBe(true);
    expect(isTrialBlocked(TRIAL_LIMIT + 3, false)).toBe(true);
  });

  it('allows a free user under the limit', () => {
    expect(isTrialBlocked(0, false)).toBe(false);
    expect(isTrialBlocked(TRIAL_LIMIT - 1, false)).toBe(false);
  });

  it('honors a custom limit', () => {
    expect(isTrialBlocked(2, false, 2)).toBe(true);
    expect(isTrialBlocked(1, false, 2)).toBe(false);
  });
});

describe('isTrialExhaustedError', () => {
  it('detects the server trial_exhausted rejection', () => {
    expect(isTrialExhaustedError({ code: 'P0001', message: 'trial_exhausted' })).toBe(true);
  });

  it('ignores other errors and non-objects', () => {
    expect(isTrialExhaustedError({ message: 'daily_quota_exceeded' })).toBe(false);
    expect(isTrialExhaustedError(new Error('network'))).toBe(false);
    expect(isTrialExhaustedError(null)).toBe(false);
    expect(isTrialExhaustedError('trial_exhausted')).toBe(false);
  });
});

describe('isExpectedGateRejection', () => {
  it('matches the by-design gate rejections', () => {
    expect(isExpectedGateRejection({ message: 'trial_exhausted' })).toBe(true);
    expect(isExpectedGateRejection({ message: 'daily_quota_exceeded' })).toBe(true);
  });

  it('does not match genuine errors or non-objects', () => {
    expect(isExpectedGateRejection({ message: 'permission denied' })).toBe(false);
    expect(isExpectedGateRejection({})).toBe(false); // no message -> '' fallback
    expect(isExpectedGateRejection(new Error('network'))).toBe(false);
    expect(isExpectedGateRejection(null)).toBe(false);
  });
});
