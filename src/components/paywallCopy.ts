export const PRO_FEATURES = [
  'Unlimited voice entries',
  'Advanced IFS analysis',
  'Priority support',
  'Full parts map',
  'Historical insights',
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
