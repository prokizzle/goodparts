/**
 * The server consent ledger's client calls (GOO-893, backend migration 20261002000001). Import
 * from './journal'. Parsing and error classification are pure, in services/consentLedgerState.ts;
 * the outbox that decides when to call is services/consentLedger.ts.
 */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { ledgerMs } from '../services/analyticsConsentState';
import { fromPostgrestError } from '../utils/errors';
import {
  CONSENT_APP,
  classifyLedgerError,
  parseGrantReceipt,
  parseLedgerRows,
  type ConsentKind,
  type LedgerConsent,
  type LedgerFailure,
} from '../services/consentLedgerState';
import type { ConsentChannel } from '../services/transcriptionPreferenceState';

export interface ConsentGrantRequest {
  readonly kind: ConsentKind;
  readonly version: string;
  readonly disclosureSha256: string;
  readonly channel: ConsentChannel | 'device_backfill';
  readonly clientKey: string;
  /** ISO time the person granted; the server clamps it to [the text's publication, now]. */
  readonly grantedAt: string;
  /**
   * GOO-1015, analytics only: the newest server revoke instant (ISO) the device had seen when the
   * person said yes. The server refuses the grant past any account_holder revoke newer than it,
   * whatever this device's clock says. Absent: none known, and the server checks timestamps alone.
   */
  readonly seenRevokedAt?: string;
}

/** A failed ledger call, with why ({@link LedgerFailure}). */
export type ConsentLedgerError = Error & { readonly ledgerFailure: LedgerFailure };

function ledgerError(error: { message: string; code?: string | null }): ConsentLedgerError {
  return Object.assign(fromPostgrestError(error), { ledgerFailure: classifyLedgerError(error) });
}

/** Why a thrown value failed a ledger call: its classification, or `transient` for anything else. */
export function ledgerFailureOf(error: unknown): LedgerFailure {
  if (typeof error !== 'object' || error === null) return 'transient';
  const failure = (error as { ledgerFailure?: unknown }).ledgerFailure;
  return failure === 'missing_rpc' || failure === 'withdrawn' || failure === 'superseded' || failure === 'rejected'
    ? failure
    : 'transient';
}

/**
 * GOO-1015: the account's GoodParts analytics off marker (`profiles.analytics_revoked_at`), the
 * server instant of its latest analytics revoke, as the server sends it; null when it never had one.
 * An off that found nothing live stamps no ledger row, so this is the only place a device learns of
 * it. Rejects on a failed read, or on a marker it cannot read.
 */
export async function loadAnalyticsRevokeMarker(expectedUid: string): Promise<string | null> {
  await requireSupabaseSession();
  const { data, error } = await supabase
    .from('profiles')
    .select('analytics_revoked_at')
    .eq('user_id', expectedUid)
    .maybeSingle();
  if (error) throw fromPostgrestError(error);
  const markers = (data as { analytics_revoked_at?: unknown } | null)?.analytics_revoked_at;
  if (markers === null || markers === undefined) return null;
  const marker = typeof markers === 'object' && !Array.isArray(markers)
    ? (markers as Record<string, unknown>)[CONSENT_APP]
    : markers;
  if (marker === undefined || marker === null) return null;
  // Postgres sends microseconds, which Hermes' Date.parse refuses; ledgerMs cuts them to ms.
  if (typeof marker !== 'string' || ledgerMs(marker) === null) {
    throw new Error('profiles returned an analytics marker this build cannot read');
  }
  return marker;
}

/** Records a grant for `expectedUid`'s session; resolves with the server's row (possibly an earlier one). */
export async function grantConsentRpc(request: ConsentGrantRequest, expectedUid: string): Promise<LedgerConsent> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('grant_consent', {
      p_kind: request.kind,
      p_app: CONSENT_APP,
      p_version: request.version,
      p_disclosure_sha256: request.disclosureSha256,
      p_channel: request.channel,
      p_client_key: request.clientKey,
      p_granted_at: request.grantedAt,
      // Sent only when known: a call without it is the one every earlier bundle makes.
      ...(request.seenRevokedAt === undefined ? {} : { p_seen_revoked_at: request.seenRevokedAt }),
    }),
    expectedUid,
  );
  if (error) throw ledgerError(error);
  return parseGrantReceipt(data);
}

/** The session's own ledger, pinned to `expectedUid` by both the header and the parameter. */
export async function myConsents(expectedUid: string): Promise<LedgerConsent[]> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('my_consents', { p_expected_uid: expectedUid }),
    expectedUid,
  );
  if (error) throw ledgerError(error);
  return parseLedgerRows(data);
}

/**
 * GOO-901: after Settings revokes the ChatGPT OAuth grant through Supabase Auth, close the sharing
 * grant the web consent page recorded. Not `revoke_consent('sharing')`: that is a GoodParts-wide
 * withdrawal of optional sharing (decision 023). Sends no time: the server stamps only rows recorded
 * up to Auth's latest revoke on the account, and nothing while a grant is live, so neither a device
 * clock nor a later reconnect can mis-stamp a row. Resolves with the rows stamped.
 */
export async function revokeConnectorSharingRpc(expectedUid: string): Promise<number> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('revoke_connector_sharing', { p_app: CONSENT_APP }),
    expectedUid,
  );
  if (error) throw ledgerError(error);
  return typeof data === 'number' ? data : 0;
}

/** What `revoke_analytics_consent` did (GOO-969). Instants are the server's, as Postgres sends them. */
export interface AnalyticsRevokeReceipt {
  /** When the off took force. */
  readonly at: string;
  /** The account's analytics-off marker it replaced; null when there was none. */
  readonly previousAt: string | null;
  /** The analytics rows it stamped: the account's own and those a claim carried to it. */
  readonly stampedIds: readonly number[];
}

function toRevokeReceipt(data: unknown): AnalyticsRevokeReceipt | null {
  if (typeof data !== 'object' || data === null) return null;
  const { at, previous_at: previousAt, stamped_ids: stampedIds } = data as Record<string, unknown>;
  if (typeof at !== 'string' || (previousAt !== null && typeof previousAt !== 'string')) return null;
  if (!Array.isArray(stampedIds) || !stampedIds.every((id) => Number.isSafeInteger(id))) return null;
  return { at, previousAt, stampedIds: stampedIds as number[] };
}

/**
 * GOO-969: the account holder turns analytics off. `revoke_analytics_consent` stamps the account's
 * live analytics rows directly; unlike collection and sharing it files no processing withdrawal,
 * so nothing else stops. A resend under the same `clientKey` replays the first answer. Resolves
 * with what it did, or null for an answer it cannot read.
 */
export async function revokeAnalyticsConsentRpc(
  expectedUid: string,
  clientKey: string,
): Promise<AnalyticsRevokeReceipt | null> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('revoke_analytics_consent', { p_app: CONSENT_APP, p_client_key: clientKey }),
    expectedUid,
  );
  if (error) throw ledgerError(error);
  return toRevokeReceipt(data);
}
