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
