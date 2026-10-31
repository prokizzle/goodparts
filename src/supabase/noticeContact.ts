/**
 * Where legal notices go (GOO-914, backend migration 20261030000400): the address the person chose
 * in Settings, given with the legal-notices consent it was agreed under. Import from './journal'.
 *
 * The server checks the address, the disclosure version and its hash, and keeps only the address's
 * hash as consent evidence. Nothing is saved until the person taps "Save and agree".
 */
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { fromPostgrestError } from '../utils/errors';
import { CONSENT_APP, LEGAL_NOTICES_DISCLOSURE_SHA256 } from '../services/consentLedgerState';
import { LEGAL_NOTICES_CONSENT_VERSION } from '../services/legalNoticesDisclosure';

/** The address legal notices go to, as `my_notice_contact` and `set_notice_contact` answer. */
export interface NoticeContact {
  readonly email: string;
  /** The disclosure version the person agreed to. */
  readonly version: string;
  readonly setAt: string;
}

/**
 * The ledger key for one agreement: derived from the moment the person agreed, so resending the
 * same tap is the same key and the server answers it without a second consent row.
 */
export function noticeContactClientKey(grantedAt: number): string {
  return `legal_notices:${LEGAL_NOTICES_CONSENT_VERSION}:${grantedAt}`;
}

function parseNoticeContact(rpc: string, data: unknown): NoticeContact {
  const row = typeof data === 'object' && data !== null ? (data as Record<string, unknown>) : null;
  if (
    !row ||
    typeof row.email !== 'string' ||
    typeof row.version !== 'string' ||
    typeof row.set_at !== 'string'
  ) {
    throw new Error(`${rpc} returned a response this build cannot read`);
  }
  return { email: row.email, version: row.version, setAt: row.set_at };
}

/** The sign-in address of `expectedUid`'s session, to start the field with. Null when there is none. */
export async function signInEmail(expectedUid: string): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user || user.id !== expectedUid) return null;
  return typeof user.email === 'string' && user.email.length > 0 ? user.email : null;
}

/** `expectedUid`'s address for legal notices in GoodParts, or null when none is set. */
export async function loadNoticeContact(expectedUid: string): Promise<NoticeContact | null> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('my_notice_contact', { p_app: CONSENT_APP }),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  return data === null ? null : parseNoticeContact('my_notice_contact', data);
}

/**
 * Save `email` as where legal notices go, with the consent the person gave at `grantedAt` by
 * tapping "Save and agree". A new address revokes the consent the old one was given under.
 * Pinned to `expectedUid`: if the session moved, the server refuses with session_mismatch.
 */
export async function saveNoticeContact(
  email: string,
  grantedAt: number,
  expectedUid: string,
): Promise<NoticeContact> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('set_notice_contact', {
      p_app: CONSENT_APP,
      p_email: email,
      p_version: LEGAL_NOTICES_CONSENT_VERSION,
      p_disclosure_sha256: LEGAL_NOTICES_DISCLOSURE_SHA256,
      p_client_key: noticeContactClientKey(grantedAt),
      p_granted_at: new Date(grantedAt).toISOString(),
    }),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  return parseNoticeContact('set_notice_contact', data);
}

/** Turn legal notices by email off: the address goes and its consent is revoked. */
export async function clearNoticeContact(expectedUid: string): Promise<void> {
  await requireSupabaseSession();
  const { error } = await withExpectedCaller(
    supabase.rpc('clear_notice_contact', { p_app: CONSENT_APP }),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
}
