/**
 * The pure half of the in-app security notice (GOO-913): the shape the banner reads, the response
 * parsers and the error mapping for `current_security_notice` and `ack_security_notice` (backend
 * migration 20261002000003). No client, no I/O: securityNotices.ts makes the calls.
 */
import { isSessionMismatch } from './expectedCaller';
import { isMissingRpcError } from './schemaErrors';
import { NoSupabaseSessionError } from './sessionRead';
import { withoutPostgrestDetail } from '../utils/errors';

/** The live notice, as the operator published it. `ackedAt` is null until this account acks it. */
export interface SecurityNotice {
  id: number;
  title: string;
  body: string;
  /** The server owns this vocabulary; the banner does not change with it. */
  severity: string;
  url: string | null;
  ackedAt: string | null;
}

/**
 * Why a call did not produce a result.
 *
 *   unavailable      the server does not have the RPC yet (an old database): show nothing.
 *   session_changed  the account changed or was deleted under the call.
 *   no_session       no server account on this device.
 *   not_found        the notice is unknown or not published (only the ack raises it).
 *   failed           anything else, including the network and a response this build cannot read.
 */
export type SecurityNoticeFailure = 'unavailable' | 'session_changed' | 'no_session' | 'not_found' | 'failed';

export type SecurityNoticeResult<T> = { ok: true; value: T } | { ok: false; failure: SecurityNoticeFailure };

/** The server's refusal codes, as raised by the migration. */
const NOT_AUTHENTICATED = 'not_authenticated';
const ACCOUNT_CLAIMED = 'account_claimed';
const ACCOUNT_DELETED = 'account_deleted';
const UNKNOWN_NOTICE = 'unknown_security_notice';

export function securityNoticeServerMessage(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' ? withoutPostgrestDetail(message) : null;
}

/** Maps any error from either call, a PostgREST error or a thrown one, to what the banner does. */
export function securityNoticeFailure(error: unknown): SecurityNoticeFailure {
  if (error instanceof NoSupabaseSessionError) return 'no_session';
  if (isMissingRpcError(error)) return 'unavailable';
  if (isSessionMismatch(error)) return 'session_changed';
  const message = securityNoticeServerMessage(error);
  if (message === NOT_AUTHENTICATED) return 'no_session';
  if (message === ACCOUNT_CLAIMED || message === ACCOUNT_DELETED) return 'session_changed';
  if (message === UNKNOWN_NOTICE) return 'not_found';
  return 'failed';
}

/** What a dropped connection says, from fetch on either platform, or supabase-js wrapping it. */
const TRANSPORT_MESSAGE = /network request failed|failed to fetch|fetch failed|timed out|aborted/i;

/**
 * True when the request never got a server answer: a thrown fetch TypeError, or supabase-js's
 * wrapping of one (a message and no PostgREST code). The device is offline or the connection
 * dropped, which is not a bug and must not be a Sentry event on a read that runs on every
 * foreground.
 */
export function isTransportError(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (!isRecord(error)) return false;
  const { code, message } = error;
  if (typeof code === 'string' && code.length > 0) return false;
  return typeof message === 'string' && TRANSPORT_MESSAGE.test(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isOptionalString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function parseRow(row: unknown): SecurityNotice | null {
  if (!isRecord(row)) return null;
  const { id, title, body, severity, url, acked_at: ackedAt } = row;
  if (typeof id !== 'number' || !Number.isSafeInteger(id)) return null;
  if (!isText(title) || !isText(body) || typeof severity !== 'string') return null;
  if (!isOptionalString(url) || !isOptionalString(ackedAt)) return null;
  return { id, title, body, severity, url, ackedAt };
}

/**
 * The read: `{ notice }` with null when there is no live notice, or null when the response is
 * not the RPC's (a set of at most one row).
 */
export function parseCurrentSecurityNotice(data: unknown): { notice: SecurityNotice | null } | null {
  if (!Array.isArray(data) || data.length > 1) return null;
  if (data.length === 0) return { notice: null };
  const notice = parseRow(data[0]);
  return notice ? { notice } : null;
}

/** The ack's answer: when it was recorded, or null when the response is not a timestamp. */
export function parseAckedAt(data: unknown): string | null {
  return isText(data) ? data : null;
}
