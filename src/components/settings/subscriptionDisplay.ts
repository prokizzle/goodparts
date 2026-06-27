import { packageTypeLabel } from '../paywallCopy';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export interface SubInfo {
  isPro: boolean;
  /** Store product id of the active entitlement, e.g. com.…goodparts.annual. */
  productIdentifier: string | null;
  /** ISO8601 expiry; null means a non-expiring (lifetime) entitlement. */
  expirationDate: string | null;
}

// UTC so the rendered day is stable regardless of device timezone (and so tests
// are deterministic). Returns null for an unparseable date.
export function formatExpiry(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

// Drives the GoodParts Plus row: the subtitle line and the optional "Active"
// badge shown only when the entitlement is live.
export function formatSubscription(info: SubInfo): { subtitle: string; badge?: string } {
  if (!info.isPro) return { subtitle: 'Upgrade to unlock everything' };
  const plan = info.productIdentifier ? packageTypeLabel(info.productIdentifier) : 'Plus';
  const exp = formatExpiry(info.expirationDate);
  // A lifetime product already reads "Lifetime"; don't double it up.
  if (!exp) return { subtitle: plan === 'Lifetime' ? 'Lifetime' : `${plan} · Lifetime`, badge: 'Active' };
  return { subtitle: `${plan} · Renews ${exp}`, badge: 'Active' };
}
