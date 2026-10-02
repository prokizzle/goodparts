/**
 * The pure half of the in-app privacy request service (GOO-668 C3): the kinds, the shapes the
 * screen reads, the response parsers and the error mapping for `submit_rights_request` and
 * `my_rights_requests` (backend migration 20261001000008). No client, no I/O: privacyRequests.ts
 * makes the calls.
 */
import { isSessionMismatch } from './expectedCaller';
import { isMissingRpcError } from './schemaErrors';
import { NoSupabaseSessionError } from './sessionRead';
import { withoutPostgrestDetail } from '../utils/errors';

/** The kinds the app may file. 'other' is operator-only (the migration's header says why). */
export const PRIVACY_REQUEST_KINDS = ['access', 'export', 'delete', 'correct', 'withdraw', 'appeal'] as const;
export type PrivacyRequestKind = (typeof PRIVACY_REQUEST_KINDS)[number];

/** What the screen shows the moment a request is filed: the acknowledgement. */
export interface PrivacyRequestReceipt {
  ref: string;
  kind: PrivacyRequestKind;
  receivedAt: string;
  dueAt: string;
}

/**
 * One past request, any channel. `kind`, `outcome` and `appealOutcome` stay strings: the server
 * owns those vocabularies, and a value this build does not know is shown generically rather than
 * dropping the request from the person's own history.
 */
export interface PrivacyRequestSummary {
  ref: string;
  kind: string;
  receivedAt: string;
  /** The effective deadline: the extended one once an extension is recorded. */
  dueAt: string;
  extended: boolean;
  respondedAt: string | null;
  outcome: string | null;
  appealReceivedAt: string | null;
  appealDueAt: string | null;
  appealDecidedAt: string | null;
  appealOutcome: string | null;
}

/**
 * Why a call did not produce a result.
 *
 *   unavailable      the server does not have the RPC yet: email instead.
 *   rate_limited     five requests today already.
 *   session_changed  the account changed or was deleted under the screen; nothing was filed.
 *   no_session       no server account on this device.
 *   failed           anything else, including a response this build cannot read.
 */
export type PrivacyRequestFailure = 'unavailable' | 'rate_limited' | 'session_changed' | 'no_session' | 'failed';

export type PrivacyRequestResult<T> = { ok: true; value: T } | { ok: false; failure: PrivacyRequestFailure };

/** The server's refusal codes, as raised by the migration. */
const RATE_LIMITED = 'rights_request_rate_limited';
const NOT_AUTHENTICATED = 'not_authenticated';
/** The anonymous account was claimed into a signed-in one (and deleted) after the screen read it. */
const ACCOUNT_CLAIMED = 'account_claimed';
/** The account was deleted while this session's token was still valid (GOO-912). */
const ACCOUNT_DELETED = 'account_deleted';

/** The largest list the server returns; a longer answer is not the RPC this code was written for. */
export const PRIVACY_REQUEST_LIST_LIMIT = 50;

export function serverMessage(error: unknown): string | null {
  if (typeof error !== 'object' || error === null) return null;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' ? withoutPostgrestDetail(message) : null;
}

/** Maps any error from either call, a PostgREST error or a thrown one, to what the screen does. */
export function privacyRequestFailure(error: unknown): PrivacyRequestFailure {
  if (error instanceof NoSupabaseSessionError) return 'no_session';
  if (isMissingRpcError(error)) return 'unavailable';
  if (isSessionMismatch(error)) return 'session_changed';
  const message = serverMessage(error);
  if (message === RATE_LIMITED) return 'rate_limited';
  if (message === NOT_AUTHENTICATED) return 'no_session';
  if (message === ACCOUNT_CLAIMED || message === ACCOUNT_DELETED) return 'session_changed';
  return 'failed';
}

function isKind(value: unknown): value is PrivacyRequestKind {
  return typeof value === 'string' && (PRIVACY_REQUEST_KINDS as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The status fields that are null until their step happens, and a string after. */
const NULLABLE_FIELDS = [
  'responded_at',
  'outcome',
  'appeal_received_at',
  'appeal_due_at',
  'appeal_decided_at',
  'appeal_outcome',
] as const;

/** The receipt, or null when the response is not one. */
export function parsePrivacyRequestReceipt(data: unknown): PrivacyRequestReceipt | null {
  if (!isRecord(data)) return null;
  const { ref, kind, received_at: receivedAt, due_at: dueAt } = data;
  if (typeof ref !== 'string' || !isKind(kind)) return null;
  if (typeof receivedAt !== 'string' || typeof dueAt !== 'string') return null;
  return { ref, kind, receivedAt, dueAt };
}

function parseSummary(row: unknown): PrivacyRequestSummary | null {
  if (!isRecord(row)) return null;
  const { ref, kind, received_at: receivedAt, due_at: dueAt, extended } = row;
  if (typeof ref !== 'string' || typeof kind !== 'string') return null;
  if (typeof receivedAt !== 'string' || typeof dueAt !== 'string' || typeof extended !== 'boolean') return null;
  if (!NULLABLE_FIELDS.every((key) => row[key] === null || typeof row[key] === 'string')) return null;
  const text = (key: (typeof NULLABLE_FIELDS)[number]) => row[key] as string | null;
  return {
    ref,
    kind,
    receivedAt,
    dueAt,
    extended,
    respondedAt: text('responded_at'),
    outcome: text('outcome'),
    appealReceivedAt: text('appeal_received_at'),
    appealDueAt: text('appeal_due_at'),
    appealDecidedAt: text('appeal_decided_at'),
    appealOutcome: text('appeal_outcome'),
  };
}

/**
 * The list, or null when the response is not one. One unreadable row fails the whole answer:
 * this is the person's record of what they asked for, and a list with a silent gap in it reads
 * as "we never got that request".
 */
export function parsePrivacyRequestList(data: unknown): PrivacyRequestSummary[] | null {
  if (!Array.isArray(data) || data.length > PRIVACY_REQUEST_LIST_LIMIT) return null;
  const rows = data.map(parseSummary);
  return rows.every((row): row is PrivacyRequestSummary => row !== null) ? rows : null;
}
