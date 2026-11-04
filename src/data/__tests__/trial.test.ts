import { fromPostgrestError } from '../../utils/errors';
import { DAILY_LIMIT_MESSAGE, SAVE_GATE_MESSAGE } from '../../services/recordingFlowMessages';
import {
  isTrialBlocked,
  isTrialExhaustedError,
  shouldBlockRecordingForTrial,
  isExpectedGateRejection,
  gateRejectionMessage,
  TRIAL_LIMIT,
} from '../trial';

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

// The five-free-entries gate, which no store platform runs since goodparts-91h: these pin the
// counting path (`isTrialBlocked`) and its fail-open rules for a platform without a store trial.
describe('shouldBlockRecordingForTrial (GOO-484)', () => {
  const base = { rcReady: true, rcError: null, productsUnavailable: false, entitlementKnown: true, trialEntriesUsed: TRIAL_LIMIT, subscribed: false, paywallOn: true };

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

  // GOO-1019: the paywall kill switch off lets everyone through. The server skips its trial check
  // too, so a take the client let past is admitted, not refused.
  it('never blocks while the paywall kill switch is off, even for a trial-exhausted free user', () => {
    expect(shouldBlockRecordingForTrial({ ...base, paywallOn: false })).toBe(false);
  });
});

describe('isTrialExhaustedError', () => {
  it('detects the server trial_exhausted rejection', () => {
    expect(isTrialExhaustedError({ code: 'P0001', message: 'trial_exhausted' })).toBe(true);
  });

  // GOO-764. Both admit paths throw supabase-js's error through fromPostgrestError, which appends
  // the SQLSTATE: what reaches the app is `trial_exhausted [code=P0001]`, never the bare code. An
  // equality check missed it, so the paywall never opened on this refusal and the failed card
  // showed the raw token.
  it('detects the rejection as the admit paths throw it, wrapped with its PostgREST detail', () => {
    const wrapped = fromPostgrestError({ message: 'trial_exhausted', code: 'P0001', details: null, hint: null });
    expect(wrapped.message).toBe('trial_exhausted [code=P0001]');
    expect(isTrialExhaustedError(wrapped)).toBe(true);
    expect(isTrialExhaustedError(new Error('trial_exhausted [code=P0001 details=x hint=y]'))).toBe(true);
  });

  it('strips only a trailing PostgREST detail block, so a longer code or a bracketed message stays unknown', () => {
    expect(isTrialExhaustedError(new Error('trial_exhausted [note=x]'))).toBe(false);
    expect(isTrialExhaustedError(new Error('trial_exhausted_soon [code=P0001]'))).toBe(false);
    expect(isTrialExhaustedError(new Error('not_trial_exhausted [code=P0001]'))).toBe(false);
  });

  it('ignores other errors and non-objects', () => {
    expect(isTrialExhaustedError({ message: 'daily_quota_exceeded' })).toBe(false);
    expect(isTrialExhaustedError({ message: 42 })).toBe(false);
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

  it('matches them as the admit paths throw them, wrapped by fromPostgrestError', () => {
    expect(isExpectedGateRejection(fromPostgrestError({ message: 'trial_exhausted', code: 'P0001' }))).toBe(true);
    expect(isExpectedGateRejection(fromPostgrestError({ message: 'daily_quota_exceeded', code: 'P0001' }))).toBe(true);
    expect(isExpectedGateRejection(new Error('permission denied [code=42501]'))).toBe(false);
  });

  it('does not match genuine errors or non-objects', () => {
    expect(isExpectedGateRejection({ message: 'permission denied' })).toBe(false);
    expect(isExpectedGateRejection({})).toBe(false); // no message -> '' fallback
    expect(isExpectedGateRejection(new Error('network'))).toBe(false);
    expect(isExpectedGateRejection(null)).toBe(false);
  });
});

// goodparts-npww (decision 042 amended): the funnel showed the paywall on the first take turned
// almost every new user away, so iOS and Android count the five free entries again. The paywall
// still offers the 3-day trial on Annual once they are used.
describe('shouldBlockRecordingForTrial after the five free entries (goodparts-npww)', () => {
  const user = { rcReady: true, rcError: null, productsUnavailable: false, entitlementKnown: true, trialEntriesUsed: 0, subscribed: false, paywallOn: true };

  it('lets a non-subscriber record every free entry, then blocks the next take', () => {
    for (let used = 0; used < TRIAL_LIMIT; used += 1) {
      expect(shouldBlockRecordingForTrial({ ...user, trialEntriesUsed: used })).toBe(false);
    }
    expect(shouldBlockRecordingForTrial({ ...user, trialEntriesUsed: TRIAL_LIMIT })).toBe(true);
  });

  it("fails open while this account's entitlement is unknown: identification pending or failed after bootstrap", () => {
    expect(shouldBlockRecordingForTrial({ ...user, entitlementKnown: false, trialEntriesUsed: TRIAL_LIMIT })).toBe(false);
  });
});

// The free-entries card, on every platform (goodparts-npww).
describe('gateRejectionMessage', () => {
  it('offers the subscription for the trial refusal, bare or wrapped', () => {
    expect(gateRejectionMessage(fromPostgrestError({ message: 'trial_exhausted', code: 'P0001' }))).toBe(SAVE_GATE_MESSAGE);
    expect(gateRejectionMessage({ message: 'trial_exhausted' })).toBe(SAVE_GATE_MESSAGE);
  });

  // GOO-764. The 50-a-day cap refuses subscribers as well as free users. Once the wrapped code was
  // recognised as a gate, its card borrowed the trial copy and told a paying user they were out
  // of free entries and should subscribe.
  it('tells someone at the daily cap to come back tomorrow, never to subscribe', () => {
    const copy = gateRejectionMessage(fromPostgrestError({ message: 'daily_quota_exceeded', code: 'P0001' }));
    expect(copy).toBe(DAILY_LIMIT_MESSAGE);
    expect(copy).not.toMatch(/subscribe|free/i);
    expect(gateRejectionMessage({ message: 'daily_quota_exceeded' })).toBe(DAILY_LIMIT_MESSAGE);
  });

  it('has no copy for anything that is not a gate', () => {
    expect(gateRejectionMessage(new Error('Network request failed'))).toBeNull();
    expect(gateRejectionMessage(new Error('reanalyze_daily_quota_exceeded [code=P0001]'))).toBeNull();
    // A lookup keyed on the code must not reach an object's inherited members.
    expect(gateRejectionMessage({ message: 'constructor' })).toBeNull();
    expect(gateRejectionMessage(null)).toBeNull();
  });

  it('agrees with isExpectedGateRejection on what a gate is', () => {
    for (const e of [
      { message: 'trial_exhausted' },
      { message: 'daily_quota_exceeded [code=P0001]' },
      { message: 'permission denied' },
      { message: 'constructor' },
      null,
    ]) {
      expect(gateRejectionMessage(e) !== null).toBe(isExpectedGateRejection(e));
    }
  });
});
