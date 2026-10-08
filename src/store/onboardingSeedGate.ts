import type { OnboardingProfile } from '../services/onboardingProfile';
import { livedEntries } from '../data/entryProvenance';

/**
 * Decide whether to fire the backend `seed_prompts` RPC for this session.
 *
 * Fire-and-forget, exactly once, and only for a brand-new user:
 * - Supabase path only (the RPC + worker seed stage live there; the Firebase
 *   fallback relies on client templating);
 * - never re-fire once seeded (`seededAt` stamped after a successful call);
 * - skip returning users who already have lived entries (entry-derived prompts will
 *   personalize the app, and the backend RPC no-ops for them anyway). Imported past writing
 *   does not count (decision 017): an account whose only entries are an import is still new;
 * - only worth a call when onboarding actually captured a hint to personalize on;
 * - never seed one account from another account's answers. The profile is a single
 *   device-wide record, so after a switch it can still hold the previous account's
 *   onboarding, and `seed_prompts` is account-scoped (GOO-556). A profile with no
 *   `capturedForUid` predates that field and is allowed through: it belongs to the account
 *   that was onboarding when it was written, and refusing it would strand users who are
 *   mid-onboarding across the upgrade.
 *
 * Pure so the gating is unit-tested even though the trigger site (journalStore)
 * and the RPC (supabase/journal) are not.
 */
export function shouldSeedPrompts(opts: {
  useSupabase: boolean;
  /** The loaded entries. Only lived takes count; imports are ignored (see entryProvenance). */
  entries: readonly object[];
  profile: OnboardingProfile;
  /** The account about to be seeded. */
  uid: string | null;
}): boolean {
  const { useSupabase, entries, profile, uid } = opts;
  if (!useSupabase) return false;
  if (profile.seededAt !== null) return false;
  if (livedEntries(entries).length > 0) return false;
  if (profile.capturedForUid !== null && profile.capturedForUid !== uid) return false;
  return profile.firstPart !== null || profile.focus !== null;
}

/**
 * The onboarding profile to personalise the journal's fallback prompt with, or null.
 *
 * Same account rule as {@link shouldSeedPrompts}, for the client-side consumer. The profile is
 * one device-wide record, so after a switch the journal tab could otherwise render the
 * previous account's `firstPart` and `focus` as a brand-new account's daily prompt, even though
 * the backend seed correctly refused them (GOO-556). A profile with no `capturedForUid`
 * predates that field and is kept, for the same reason the seed gate keeps it.
 */
export function onboardingSeedFor(
  profile: OnboardingProfile | null,
  uid: string | null,
): OnboardingProfile | null {
  if (profile === null) return null;
  // An unowned profile that was ALREADY seeded can never be claimed: maybeSeedOnboardingPrompts
  // returns before its claim once seededAt is set. Offering it would give every account that
  // ever uses this device the first account's answers, forever. An unowned, unseeded profile
  // is still offered — the next seed claims it.
  if (profile.capturedForUid === null) return profile.seededAt === null ? profile : null;
  return profile.capturedForUid === uid ? profile : null;
}
