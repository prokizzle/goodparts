import { shouldSeedPrompts } from '../onboardingSeedGate';
import type { OnboardingProfile } from '../../services/onboardingProfile';

const profile = (over: Partial<OnboardingProfile> = {}): OnboardingProfile => ({
  firstPart: 'Inner Critic',
  focus: 'stress',
  seededAt: null,
  ...over,
});

describe('shouldSeedPrompts', () => {
  it('fires for a brand-new Supabase user with a hint and no entries', () => {
    expect(shouldSeedPrompts({ useSupabase: true, entryCount: 0, profile: profile() })).toBe(true);
  });

  it('fires when only a focus hint is present', () => {
    expect(
      shouldSeedPrompts({ useSupabase: true, entryCount: 0, profile: profile({ firstPart: null }) }),
    ).toBe(true);
  });

  it('fires when only a firstPart hint is present', () => {
    expect(
      shouldSeedPrompts({ useSupabase: true, entryCount: 0, profile: profile({ focus: null }) }),
    ).toBe(true);
  });

  it('does not fire off the Supabase path', () => {
    expect(shouldSeedPrompts({ useSupabase: false, entryCount: 0, profile: profile() })).toBe(false);
  });

  it('does not fire once already seeded', () => {
    expect(
      shouldSeedPrompts({ useSupabase: true, entryCount: 0, profile: profile({ seededAt: 1720000000000 }) }),
    ).toBe(false);
  });

  it('does not fire for a returning user with entries', () => {
    expect(shouldSeedPrompts({ useSupabase: true, entryCount: 3, profile: profile() })).toBe(false);
  });

  it('does not fire when onboarding captured no hint', () => {
    expect(
      shouldSeedPrompts({ useSupabase: true, entryCount: 0, profile: profile({ firstPart: null, focus: null }) }),
    ).toBe(false);
  });
});
