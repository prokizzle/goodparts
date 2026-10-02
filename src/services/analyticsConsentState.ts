/**
 * Whether this account has consented to product analytics, worked out from the consent ledger
 * (GOO-776, decision 034). Pure.
 *
 * - `granted`: the account's own live `analytics` row for GoodParts, for a disclosure version
 *   this build registers, with no processing withdrawal in force.
 * - `withdrawn`: any active processing withdrawal, or a revoked analytics row and no live one.
 *   Deliberately broad: a withdrawal of anything stops analytics too.
 * - `declined`: the person said no on this device (a setter future consent UI will call).
 * - `none`: nothing recorded. The state before the ledger answers, and the state while no
 *   analytics disclosure is registered, which is every build until Nick registers one.
 *
 * Only `granted` lets anything reach PostHog.
 */
import { CONSENT_APP, type LedgerConsent } from './consentLedgerState';

export type AnalyticsConsentState = 'none' | 'granted' | 'declined' | 'withdrawn';

export interface AnalyticsConsentInputs {
  /** The account's `my_consents()` rows, every kind. */
  readonly rows: readonly LedgerConsent[];
  /** Analytics disclosure versions this build registers (consent-disclosures.json). */
  readonly registeredVersions: readonly string[];
  /** Any processing withdrawal in force for the account. */
  readonly processingWithdrawn: boolean;
  /** The person declined analytics on this device. */
  readonly locallyDeclined: boolean;
}

export function deriveAnalyticsConsent(inputs: AnalyticsConsentInputs): AnalyticsConsentState {
  if (inputs.processingWithdrawn) return 'withdrawn';
  if (inputs.locallyDeclined) return 'declined';
  // A row carried in from a claimed anonymous journal is that journal's answer, not this account's.
  const own = inputs.rows.filter((row) => row.kind === 'analytics' && row.app === CONSENT_APP && !row.carried);
  const live = own.some((row) => row.revokedAt === null && inputs.registeredVersions.includes(row.version));
  if (live) return 'granted';
  return own.some((row) => row.revokedAt !== null) ? 'withdrawn' : 'none';
}

/** The analytics versions a disclosure registry lists for GoodParts. */
export function registeredAnalyticsVersions(
  disclosures: readonly { readonly kind: string; readonly app: string; readonly version: string }[],
): string[] {
  return disclosures
    .filter((disclosure) => disclosure.kind === 'analytics' && disclosure.app === CONSENT_APP)
    .map((disclosure) => disclosure.version);
}
