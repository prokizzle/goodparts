import { onboardingSeedFor, shouldSeedPrompts } from '../onboardingSeedGate';
import type { OnboardingProfile } from '../../services/onboardingProfile';

const profile = (over: Partial<OnboardingProfile> = {}): OnboardingProfile => ({
  firstPart: 'Inner Critic',
  focus: 'stress',
  seededAt: null,
  capturedForUid: null,
  ...over,
});

const TAKE = { source: 'take' };
const IMPORTED = { source: 'import' };

describe('shouldSeedPrompts', () => {
  it('seeds an account whose only entries are imported past writing (decision 017)', () => {
    expect(shouldSeedPrompts({ useSupabase: true, entries: [IMPORTED, IMPORTED], profile: profile(), uid: 'user-a' })).toBe(true);
  });

  it('counts a take with no source read as lived', () => {
    expect(shouldSeedPrompts({ useSupabase: true, entries: [IMPORTED, {}], profile: profile(), uid: 'user-a' })).toBe(false);
  });

  it('fires for a brand-new Supabase user with a hint and no entries', () => {
    expect(shouldSeedPrompts({ useSupabase: true, entries: [], profile: profile(), uid: 'user-a' })).toBe(true);
  });

  it('fires when only a focus hint is present', () => {
    expect(
      shouldSeedPrompts({ useSupabase: true, entries: [], profile: profile({ firstPart: null }), uid: 'user-a' }),
    ).toBe(true);
  });

  it('fires when only a firstPart hint is present', () => {
    expect(
      shouldSeedPrompts({ useSupabase: true, entries: [], profile: profile({ focus: null }), uid: 'user-a' }),
    ).toBe(true);
  });

  it('does not fire off the Supabase path', () => {
    expect(shouldSeedPrompts({ useSupabase: false, entries: [], profile: profile(), uid: 'user-a' })).toBe(false);
  });

  it('does not fire once already seeded', () => {
    expect(
      shouldSeedPrompts({ useSupabase: true, entries: [], profile: profile({ seededAt: 1720000000000 }), uid: 'user-a' }),
    ).toBe(false);
  });

  it('does not fire for a returning user with entries', () => {
    expect(shouldSeedPrompts({ useSupabase: true, entries: [TAKE, TAKE, TAKE], profile: profile(), uid: 'user-a' })).toBe(false);
  });

  it('does not fire when onboarding captured no hint', () => {
    expect(
      shouldSeedPrompts({ useSupabase: true, entries: [], profile: profile({ firstPart: null, focus: null }), uid: 'user-a' }),
    ).toBe(false);
  });
});

describe('shouldSeedPrompts across accounts', () => {
  it('refuses to seed one account from another account\'s onboarding answers', () => {
    // The profile is a single device-wide record with no account in it, and `seed_prompts` is
    // account-scoped — so without this check a switch seeds B's prompts from A's answers and
    // stamps the shared seededAt, leaving the account that needed it unseeded (GOO-556).
    expect(
      shouldSeedPrompts({
        useSupabase: true,
        entries: [],
        profile: profile({ capturedForUid: 'user-a' }),
        uid: 'user-b',
      }),
    ).toBe(false);
  });

  it('seeds when the answers belong to the account being seeded', () => {
    expect(
      shouldSeedPrompts({
        useSupabase: true,
        entries: [],
        profile: profile({ capturedForUid: 'user-a' }),
        uid: 'user-a',
      }),
    ).toBe(true);
  });

  it('seeds a profile written before the account was recorded', () => {
    // Legacy record: it belongs to whoever was onboarding when it was written, and refusing it
    // would strand users who upgrade mid-onboarding.
    expect(
      shouldSeedPrompts({
        useSupabase: true,
        entries: [],
        profile: profile({ capturedForUid: null }),
        uid: 'user-a',
      }),
    ).toBe(true);
  });
});

describe('onboardingSeedFor', () => {
  it('has nothing to offer before the profile has loaded', () => {
    expect(onboardingSeedFor(null, 'user-a')).toBeNull();
  });

  it('offers the profile to the account that gave the answers', () => {
    const p = profile({ capturedForUid: 'user-a' });
    expect(onboardingSeedFor(p, 'user-a')).toBe(p);
  });

  it('withholds another account\'s answers from the journal prompt', () => {
    // The client half of the seed-gate rule: without it the journal tab renders A's archetype
    // and focus as B's first daily prompt even though the backend seed refused them.
    expect(onboardingSeedFor(profile({ capturedForUid: 'user-a' }), 'user-b')).toBeNull();
  });

  it('keeps an unowned profile that has not been seeded yet, since the next seed claims it', () => {
    const p = profile({ capturedForUid: null, seededAt: null });
    expect(onboardingSeedFor(p, 'user-a')).toBe(p);
  });

  it('withholds an unowned profile that was already seeded', () => {
    // A legacy install: seeded before capturedForUid existed. The seed path never reaches its
    // claim once seededAt is set, so this profile could never get an owner — offering it would
    // hand the first account's answers to every account on the device.
    expect(onboardingSeedFor(profile({ capturedForUid: null, seededAt: 1720000000000 }), 'user-b')).toBeNull();
  });
});
