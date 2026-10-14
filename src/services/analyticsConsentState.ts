/**
 * Whether this account has consented to product analytics, worked out from the consent ledger
 * (GOO-776, decision 034). Pure.
 *
 * - `granted`: the account's own live `analytics` row for GoodParts, for the disclosure version
 *   this build shows (strict re-consent, decision 039), with no processing withdrawal in force.
 * - `withdrawn`: any active processing withdrawal, or a revoked analytics row and no live one of
 *   any version. Deliberately broad: a withdrawal of anything stops analytics too.
 * - `declined`: the person said no on this device (a setter future consent UI will call).
 * - `none`: nothing recorded, or nothing for the version this build shows: a live grant of an
 *   earlier text is `none` even beside an older revoked row, so it is asked again
 *   (analyticsRegrantAskDue). The state before the ledger answers.
 *
 * Only `granted` lets anything reach PostHog.
 */
import { CONSENT_APP, type LedgerConsent } from './consentLedgerState';

export type AnalyticsConsentState = 'none' | 'granted' | 'declined' | 'withdrawn';

export interface AnalyticsConsentInputs {
  /** The account's `my_consents()` rows, every kind. */
  readonly rows: readonly LedgerConsent[];
  /**
   * The analytics disclosure versions a grant may be for: the one this build shows, if the
   * registry (consent-disclosures.json) lists it (gatedAnalyticsVersions).
   */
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
  const live = own.filter((row) => row.revokedAt === null);
  if (live.some((row) => inputs.registeredVersions.includes(row.version))) return 'granted';
  // A live grant of an earlier text was never taken back: the person is asked again, not withdrawn.
  if (live.length > 0) return 'none';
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

/**
 * The versions the gate counts (decision 039): only `current`, the text this build shows, and only
 * if the registry lists it. A grant of an earlier text attested words that did not name what this
 * build sends, so it is asked again rather than counted.
 */
export function gatedAnalyticsVersions(registered: readonly string[], current: string): string[] {
  return registered.filter((version) => version === current);
}

/**
 * The account gave a grant of an earlier analytics text that is still live, and none of `current`
 * (GOO-1102): it is asked again, once, for the new text.
 */
export function hasOutdatedAnalyticsGrant(rows: readonly LedgerConsent[], current: string): boolean {
  const own = rows.filter((row) => row.kind === 'analytics' && row.app === CONSENT_APP && !row.carried && row.revokedAt === null);
  return own.some((row) => row.version !== current) && !own.some((row) => row.version === current);
}

/** A live analytics row for GoodParts, the account's own or one a claim carried in. */
function isLiveAnalytics(row: LedgerConsent): boolean {
  return row.kind === 'analytics' && row.app === CONSENT_APP && row.revokedAt === null;
}

/**
 * Any live analytics grant for GoodParts, of any text, the account's own or carried in (GOO-1102):
 * one a decline has to revoke, though the gate may not count it.
 */
export function hasLiveAnalyticsGrant(rows: readonly LedgerConsent[]): boolean {
  return rows.some(isLiveAnalytics);
}

/**
 * A live analytics grant carried in from a claimed anonymous journal (GOO-969). The gate never
 * counts it (decision 034), so the app asks the account itself, once.
 */
export function hasCarriedAnalyticsGrant(rows: readonly LedgerConsent[]): boolean {
  return rows.some((row) => row.carried && isLiveAnalytics(row));
}

/** The rows with a `grant_consent` receipt in place of the row it names: what the ledger now holds. */
export function withAnalyticsReceipt(rows: readonly LedgerConsent[], receipt: LedgerConsent): LedgerConsent[] {
  return [...rows.filter((row) => row.id !== receipt.id), receipt];
}

/**
 * The rows after `revoke_consent('analytics')` took force at `at`. It stamps the account's live
 * rows and those a claim carried to it, so a revoke also settles the ask after a claim: the
 * carried grant is gone for the account, on every device.
 */
export function withAnalyticsRevoked(rows: readonly LedgerConsent[], at: string): LedgerConsent[] {
  return rows.map((row) => (isLiveAnalytics(row) ? { ...row, revokedAt: at } : row));
}

/** The analytics revokes a ledger answer shows, as a grant made against it is ordered after. */
export interface AnalyticsRevokesSeen {
  /** The revoked analytics rows (own or carried): the revokes the person had seen. */
  readonly ids: readonly number[];
  /** The latest of their server instants, in ms, or null when there is none it can read. */
  readonly latestAt: number | null;
}

function isRevokedAnalytics(row: LedgerConsent): row is LedgerConsent & { readonly revokedAt: string } {
  return row.kind === 'analytics' && row.app === CONSENT_APP && row.revokedAt !== null;
}

/**
 * A ledger instant in ms. Postgres sends microseconds; they are cut to milliseconds, so the
 * instant read is never later than the server's.
 */
export function ledgerMs(at: string): number | null {
  const ms = Date.parse(at.replace(/(\.\d{3})\d+/, (_match, millis: string) => millis));
  return Number.isFinite(ms) ? ms : null;
}

/**
 * GOO-969: the revokes in `rows`. grant_consent refuses an analytics grant stamped no later than a
 * revoke, comparing the device's clock with the server's; a grant is stamped after `latestAt` so a
 * slow device clock never makes a re-enable look older than the revoke it follows.
 */
export function analyticsRevokesIn(rows: readonly LedgerConsent[]): AnalyticsRevokesSeen {
  const revoked = rows.filter(isRevokedAnalytics);
  const instants = revoked.flatMap((row) => {
    const ms = ledgerMs(row.revokedAt);
    return ms === null ? [] : [ms];
  });
  return {
    ids: revoked.map((row) => row.id),
    latestAt: instants.length > 0 ? Math.max(...instants) : null,
  };
}

/**
 * GOO-969: `rows` hold an analytics revoke a grant's maker had not seen (`seen`, the ids it saw
 * revoked). The grant came before that revoke, whatever either clock says, so the revoke wins.
 */
export function hasUnseenAnalyticsRevoke(rows: readonly LedgerConsent[], seen: readonly number[]): boolean {
  return rows.some((row) => isRevokedAnalytics(row) && !seen.includes(row.id));
}
