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

// The three plans packageTypeLabel can actually name. Anything else it hands back
// unchanged, which is the right answer on the paywall — that label sits beside a package
// the user is choosing, so echoing an unfamiliar one is better than inventing a name — and
// the wrong answer here, where the same passthrough would print a raw store id like
// com.feelingmindful.goodparts.weekly into a settings row.
//
// Narrowed at this call site rather than in packageTypeLabel, which PaywallCTAButton and
// paywallPlanDisplay also depend on for exactly that passthrough.
const NAMED_PLANS: ReadonlySet<string> = new Set(['Lifetime', 'Annual', 'Monthly']);

// A subscriber whose plan we cannot name is still a subscriber, and "Pro" is the one word
// that is true of every entitlement — the same fallback used when there is no product id
// at all.
function planLabel(productIdentifier: string | null): string {
  if (!productIdentifier) return 'Pro';
  const label = packageTypeLabel(productIdentifier);
  return NAMED_PLANS.has(label) ? label : 'Pro';
}

// Drives the GoodParts Pro row: the subtitle line and the optional "Active"
// badge shown only when the entitlement is live.
export function formatSubscription(info: SubInfo): { subtitle: string; badge?: string } {
  if (!info.isPro) return { subtitle: 'Upgrade to unlock everything' };
  const plan = planLabel(info.productIdentifier);
  const exp = formatExpiry(info.expirationDate);
  // A lifetime product already reads "Lifetime"; don't double it up.
  if (!exp) return { subtitle: plan === 'Lifetime' ? 'Lifetime' : `${plan} · Lifetime`, badge: 'Active' };
  return { subtitle: `${plan} · Renews ${exp}`, badge: 'Active' };
}
