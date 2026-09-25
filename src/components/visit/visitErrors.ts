/**
 * What a failed Visit save means (GOO-609), from the error createPartVisit threw.
 *
 * Unmapped, the user would read the server's token, e.g. `account_claimed [code=28000]`. And
 * because a sent payload is frozen (visitDraft.ts), a refusal that would fail again on the same
 * payload must not offer a retry: the deterministic ones are `rejected`, not `retry`.
 *
 * Pure: no I/O, no clock.
 */

import { isProcessingWithdrawnRefusal } from '../../services/consentGate';
import { isSessionMismatch } from '../../supabase/expectedCaller';
import { isNoSupabaseSession } from '../../supabase/sessionRead';

export type VisitSaveRefusal =
  /** Processing is withdrawn for the account (GOO-684). */
  | 'withdrawn'
  /** The session is not the account the Visit was started for, or there is none. */
  | 'account_changed'
  /** The part was merged away or deleted while the Visit was open. */
  | 'part_gone'
  /** The device clock is more than five minutes ahead of the server's. */
  | 'clock'
  /** A payload the server will never accept. The app should never send one. */
  | 'rejected'
  /** Anything else, a network failure included. The same payload may land on a retry. */
  | 'retry';

const ACCOUNT_CODES: readonly string[] = ['account_claimed', 'not_authenticated'];
const REJECTED_CODES: readonly string[] = [
  'invalid_visit_kind',
  'invalid_visit_prompt',
  'invalid_visit_stance',
  'invalid_visit_shape',
  'visit_field_too_long',
];

/**
 * The server's code: the message before the diagnostics fromPostgrestError appends as
 * ` [code=…]`. Read from an Error or a string, as the withdrawal check reads it.
 */
export function visitServerCode(error: unknown): string | null {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : null;
  return message === null ? null : message.split(' [', 1)[0];
}

/**
 * First match wins. The withdrawal comes first because it is matched as a substring
 * (consentGate.ts): a message that carries the marker anywhere is the withdrawal. Codes are
 * matched exactly, so a longer code that merely starts with one of these falls through to retry.
 */
export function visitSaveRefusal(error: unknown): VisitSaveRefusal {
  if (isProcessingWithdrawnRefusal(error)) return 'withdrawn';
  const code = visitServerCode(error) ?? '';
  if (isSessionMismatch(error) || isNoSupabaseSession(error) || ACCOUNT_CODES.includes(code)) {
    return 'account_changed';
  }
  if (code === 'part_not_found') return 'part_gone';
  if (code === 'invalid_visit_times') return 'clock';
  if (REJECTED_CODES.includes(code)) return 'rejected';
  return 'retry';
}

/** A fault retries the same payload; a clock refusal retries it with new times. */
export function visitSaveCanRetry(refusal: VisitSaveRefusal): boolean {
  return refusal === 'retry' || refusal === 'clock';
}

/**
 * Worth a Sentry report: a fault, or a refusal the app should never cause, such as a stance or
 * prompt the server does not know. The account and consent refusals are the user's own state.
 */
export function visitSaveShouldReport(refusal: VisitSaveRefusal): boolean {
  return refusal === 'retry' || refusal === 'rejected';
}
