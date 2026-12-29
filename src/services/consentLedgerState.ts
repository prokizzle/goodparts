/**
 * The pure half of the server consent ledger (GOO-893): the idempotency key, reading the ledger's
 * answers, classifying its refusals, and reconciling the device's grant with the server's rows.
 *
 * The server keeps evidence (`public.consents`); `processing_withdrawals` stays the only enforcement
 * authority. On the device the precedence is: an active withdrawal, then a server revoke, then a
 * server grant, then a device grant. Decision 003 (GOO-893 amendment) has the rules.
 */
import { isMissingRpcError } from '../supabase/schemaErrors';
import { withoutPostgrestDetail } from '../utils/errors';
import {
  CLOUD_CONSENT_VERSION,
  cloudConsentFor,
  dropGrant,
  restoreGrant,
  type CloudConsentGrant,
  type TranscriptionPreference,
} from './transcriptionPreferenceState';

/**
 * Lowercase hex sha256 of `CLOUD_DISCLOSURE_TEXT`'s UTF-8 text (the consent screen's title and
 * summary and the full text behind "See details", GOO-1003): what a grant attests it showed, checked
 * by the server against its registry. consentLedgerState.test.ts holds it to the text and to the
 * generated registry copy (consent-disclosures.json), so wording edited without a
 * CLOUD_CONSENT_VERSION bump fails CI instead of producing grants nobody can verify. Kept out of
 * cloudDisclosure.ts, whose whole source is hashed by cloudConsentAccountContract.test.ts.
 */
export const CLOUD_DISCLOSURE_SHA256 = 'eab0d5c5760bdd1ea879061b3f516b0d694f3e6a27764e32cf4b9fbb43b36480';

/**
 * Lowercase hex sha256 of `ANALYTICS_DISCLOSURE_TEXT` (analyticsDisclosure.ts, GOO-969): what an
 * analytics grant attests it showed. analyticsDisclosure.test.ts holds it to the text and to the
 * registry copy, and pins that file's whole source to ANALYTICS_CONSENT_VERSION, which is why the
 * hash lives here rather than beside the text.
 */
export const ANALYTICS_DISCLOSURE_SHA256 = '220f343cb71883297be7bcc8ff6c5213808a5ed1e7090e4e820a08bb5250a473';

/**
 * Lowercase hex sha256 of `LEGAL_NOTICES_DISCLOSURE_TEXT` (legalNoticesDisclosure.ts, GOO-914):
 * what a legal-notices consent attests it showed. set_notice_contact checks it against the
 * registry. legalNoticesDisclosure.test.ts holds it to the text and to the registry copy, and pins
 * that file's whole source to LEGAL_NOTICES_CONSENT_VERSION, which is why the hash lives here.
 * The ledger state below never reads this kind: the Legal notices screen reads my_notice_contact.
 */
export const LEGAL_NOTICES_DISCLOSURE_SHA256 = '9965815faa3a6f669ec3731846178f4ed836e2467c5bfbf2f97222fb5b98cf1f';

/** The app column every GoodParts grant carries until the JWT has an app claim (GOO-857). */
export const CONSENT_APP = 'goodparts';

/**
 * `analytics` is read for the analytics consent gate (GOO-776, analyticsConsentState.ts) and
 * granted from the analytics consent UI (GOO-969, analyticsIntent.ts).
 */
export type ConsentKind = 'collection' | 'sharing' | 'analytics';

const KNOWN_KINDS: ReadonlySet<string> = new Set<ConsentKind>(['collection', 'sharing', 'analytics']);

/** One row of `my_consents()` or one receipt of `grant_consent`, as this build reads it. */
export interface LedgerConsent {
  readonly id: number;
  readonly kind: ConsentKind;
  readonly app: string;
  readonly version: string;
  readonly grantedAt: string;
  readonly revokedAt: string | null;
  /** Recorded under an anonymous journal this account claimed: never this account's own grant. */
  readonly carried: boolean;
}

/**
 * Why a ledger call failed, for the outbox:
 * - `missing_rpc`: the database predates the ledger. Keep the grant; send it later.
 * - `withdrawn`: a withdrawal is in force, or one made after the grant was given has since been
 *   reinstated (reinstating does not re-grant). The server wins; the device grant goes.
 * - `rejected`: the server refused the grant itself (an unknown or retired disclosure, a hash that
 *   is not the registered text, a version not yet published). A release bug: report it, keep the grant, never block on it.
 * - `superseded`: an analytics grant older than a revoke the ledger already holds for the account
 *   (`analytics_grant_superseded`, GOO-969). Settled: the revoke wins, the device grant goes and is
 *   never resent, and the gate stays closed.
 * - `transient`: anything else, including a session that moved. Keep the grant; retry.
 */
export type LedgerFailure = 'missing_rpc' | 'withdrawn' | 'superseded' | 'rejected' | 'transient';

const REJECTIONS: ReadonlySet<string> = new Set([
  'unknown_consent_disclosure',
  'consent_disclosure_retired',
  'disclosure_mismatch',
  'unknown_consent_kind',
  'unknown_consent_channel',
  'invalid_consent_client_key',
  'consent_kind_service_only',
  'consent_disclosure_not_published',
]);

/** The ledger key for a grant: derived from the stored grant, so a resend is the same key. */
export function cloudConsentClientKey(grant: CloudConsentGrant): string {
  return `cloud:${grant.version}:${grant.at}`;
}

/** Classify a PostgREST error (or one `fromPostgrestError` rendered) from a ledger RPC. */
export function classifyLedgerError(error: unknown): LedgerFailure {
  if (isMissingRpcError(error)) return 'missing_rpc';
  const message = typeof error === 'object' && error !== null ? (error as { message?: unknown }).message : undefined;
  if (typeof message !== 'string') return 'transient';
  const code = withoutPostgrestDetail(message);
  if (code === 'processing_withdrawn') return 'withdrawn';
  if (code === 'analytics_grant_superseded') return 'superseded';
  return REJECTIONS.has(code) ? 'rejected' : 'transient';
}

function unreadable(rpc: string): Error {
  return new Error(`${rpc} returned a row this build cannot read`);
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

/**
 * One row, or null for a kind this build does not know. A row it cannot READ throws instead of
 * being dropped, the rule `toActiveWithdrawal` (journalWithdrawals.ts) follows: a dropped row reads
 * as "no grant" or "not revoked", and a restore must not act on an answer it could not parse.
 */
function toLedgerConsent(rpc: string, row: unknown): LedgerConsent | null {
  if (typeof row !== 'object' || row === null) throw unreadable(rpc);
  const r = row as Record<string, unknown>;
  if (typeof r.kind !== 'string') throw unreadable(rpc);
  if (!KNOWN_KINDS.has(r.kind)) return null;
  if (
    typeof r.id !== 'number' ||
    typeof r.app !== 'string' ||
    typeof r.version !== 'string' ||
    !isTimestamp(r.granted_at) ||
    !(r.revoked_at === null || isTimestamp(r.revoked_at))
  ) {
    throw unreadable(rpc);
  }
  return {
    id: r.id,
    kind: r.kind as ConsentKind,
    app: r.app,
    version: r.version,
    grantedAt: r.granted_at,
    revokedAt: r.revoked_at,
    carried: r.carried === true,
  };
}

/** `grant_consent`'s receipt. A receipt for a kind this build does not know is unreadable. */
export function parseGrantReceipt(data: unknown): LedgerConsent {
  const consent = toLedgerConsent('grant_consent', data);
  if (!consent) throw unreadable('grant_consent');
  return consent;
}

/** `my_consents()`'s rows; a kind this build does not know is left out (it answers no question here). */
export function parseLedgerRows(data: unknown): LedgerConsent[] {
  if (!Array.isArray(data)) throw new Error('my_consents returned an unexpected response');
  return data.flatMap((row) => {
    const consent = toLedgerConsent('my_consents', row);
    return consent ? [consent] : [];
  });
}

/** The account's own cloud-collection rows for the disclosure this build shows. */
function currentCloudRows(rows: readonly LedgerConsent[]): LedgerConsent[] {
  return rows.filter(
    (row) =>
      row.kind === 'collection' && row.app === CONSENT_APP && row.version === CLOUD_CONSENT_VERSION && !row.carried,
  );
}

/**
 * The device's grant for `uid` reconciled with the ledger, run after a sign-in, a reinstall or any
 * account change, once the withdrawals have been read (GOO-893):
 *
 * 1. An active collection withdrawal: no grant. The server wins over the device.
 * 2. A live row for EXACTLY the current disclosure: the grant is restored at the server's time,
 *    acknowledged. Any other version, live or not, never restores, so the person is asked again.
 * 3. No live row, and the device's grant was acknowledged: the server revoked it, so it goes.
 * 4. No live row, an unacknowledged device grant, and a current-version row revoked at or after
 *    it was given: the revocation is newer, so it goes.
 * 5. Otherwise an unacknowledged grant stays, for the outbox to send (a backfill).
 *
 * The engine `choice` is never touched: it stays device-wide.
 */
export function reconcileWithLedger(
  pref: TranscriptionPreference,
  uid: string,
  rows: readonly LedgerConsent[],
  collectionWithdrawn: boolean,
): TranscriptionPreference {
  if (collectionWithdrawn) return dropGrant(pref, uid);
  const current = currentCloudRows(rows);
  const live = current.find((row) => row.revokedAt === null);
  if (live) return restoreGrant(pref, uid, Date.parse(live.grantedAt));
  const grant = cloudConsentFor(pref, uid);
  if (!grant) return pref;
  if (grant.recorded) return dropGrant(pref, uid);
  const revokedSince = current.some((row) => row.revokedAt !== null && Date.parse(row.revokedAt) >= grant.at);
  return revokedSince ? dropGrant(pref, uid) : pref;
}
