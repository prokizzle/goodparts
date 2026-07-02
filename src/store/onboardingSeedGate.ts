import type { OnboardingProfile } from '../services/onboardingProfile';

/**
 * Decide whether to fire the backend `seed_prompts` RPC for this session.
 *
 * Fire-and-forget, exactly once, and only for a brand-new user:
 * - Supabase path only (the RPC + worker seed stage live there; the Firebase
 *   fallback relies on client templating);
 * - never re-fire once seeded (`seededAt` stamped after a successful call);
 * - skip returning users who already have entries (entry-derived prompts will
 *   personalize the app, and the backend RPC no-ops for them anyway);
 * - only worth a call when onboarding actually captured a hint to personalize on.
 *
 * Pure so the gating is unit-tested even though the trigger site (journalStore)
 * and the RPC (supabase/journal) are not.
 */
export function shouldSeedPrompts(opts: {
  useSupabase: boolean;
  entryCount: number;
  profile: OnboardingProfile;
}): boolean {
  const { useSupabase, entryCount, profile } = opts;
  if (!useSupabase) return false;
  if (profile.seededAt !== null) return false;
  if (entryCount > 0) return false;
  return profile.firstPart !== null || profile.focus !== null;
}
