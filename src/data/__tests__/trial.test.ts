import { isTrialBlocked, isTrialExhaustedError, shouldBlockRecordingForTrial, isExpectedGateRejection, TRIAL_LIMIT } from '../trial';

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

describe('shouldBlockRecordingForTrial (GOO-484)', () => {
  const base = { rcReady: true, rcError: null, productsUnavailable: false, trialEntriesUsed: TRIAL_LIMIT, subscribed: false };

  it('blocks a trial-exhausted free user when the store is healthy', () => {
    expect(shouldBlockRecordingForTrial(base)).toBe(true);
  });

  it('never blocks a subscriber or an under-limit user', () => {
    expect(shouldBlockRecordingForTrial({ ...base, subscribed: true })).toBe(false);
    expect(shouldBlockRecordingForTrial({ ...base, trialEntriesUsed: 2 })).toBe(false);
  });

  // The app's standing rule for provider-level RC failure (rcError → gate skipped,
  // server backstop enforces) extends to an exhausted catalog load: a paywall with
  // nothing to sell is a hard lock with no path forward, while failing open costs at
  // worst a server-rejected take whose WAV is retained for retry-after-subscribe.
  // Every build-12 Android session hit exactly this lock (GOODPARTS-IOS-19).
  it('fails open when the catalog never loaded — the server gate holds the line', () => {
    expect(shouldBlockRecordingForTrial({ ...base, productsUnavailable: true })).toBe(false);
  });

  it('fails open while RC is unsettled, matching the existing gate', () => {
    expect(shouldBlockRecordingForTrial({ ...base, rcReady: false })).toBe(false);
    expect(shouldBlockRecordingForTrial({ ...base, rcError: 'configure failed' })).toBe(false);
  });
  // GOO-547: before a profile read has answered for this account the count is null, not 0. The
  // gate fails open on it: mostly a new user's first session, and the server's trial_exhausted
  // still opens the paywall for someone who really is out of takes.
  it('fails open on a count that has never been read', () => {
    expect(shouldBlockRecordingForTrial({ ...base, trialEntriesUsed: null })).toBe(false);
    expect(shouldBlockRecordingForTrial({ ...base, trialEntriesUsed: null, subscribed: true })).toBe(false);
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
