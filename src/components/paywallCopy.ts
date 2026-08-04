/**
 * Two bullets, both consequences of the one thing the entitlement actually
 * gates: recording past TRIAL_LIMIT entries (src/data/trial.ts, enforced at
 * RecordingProvider.tsx). Every other isPro consumer is UI chrome — the parts,
 * mentions and insights tabs render in full for free users today.
 *
 * "Every entry" is doing deliberate work in the second line: a free user gets
 * their first five entries read, a subscriber gets all of them. That is the
 * real difference, stated without implying a separate feature.
 *
 * Two true lines beat five where three are visibly false to anyone who has
 * opened the app. See paywallCopy.test.ts for what this list may not say.
 */
export const PRO_FEATURES = [
  'Speak as often as you need',
  'Every entry read for the parts inside it',
];

/** Maps a package type or product identifier to a human-readable label. */
export function packageTypeLabel(typeOrId: string): string {
  const u = typeOrId.toUpperCase();
  if (u === 'LIFETIME' || typeOrId.includes('lifetime')) return 'Lifetime';
  if (u === 'ANNUAL' || typeOrId.includes('annual')) return 'Annual';
  if (u === 'MONTHLY' || typeOrId.includes('monthly')) return 'Monthly';
  return typeOrId;
}

/**
 * CTA verb for the purchase button. Recurring plans → "Subscribe"; the one-time
 * lifetime product → "Get Lifetime" (never "Subscribe", which would misdescribe
 * a non-renewing purchase and risk App Review rejection).
 */
export function ctaLabel(typeOrId: string): string {
  const u = typeOrId.toUpperCase();
  if (u === 'LIFETIME' || typeOrId.includes('lifetime')) return 'Get Lifetime';
  return 'Subscribe';
}
