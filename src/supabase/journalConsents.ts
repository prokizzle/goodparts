/**
 * The server consent ledger's two client calls (GOO-893, backend migration 20261002000001). Import
 * from './journal'. Parsing and error classification are pure, in services/consentLedgerState.ts;
 * the outbox that decides when to call is services/consentLedger.ts.
 */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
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
  return failure === 'missing_rpc' || failure === 'withdrawn' || failure === 'rejected' ? failure : 'transient';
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
