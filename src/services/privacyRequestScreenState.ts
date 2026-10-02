/**
 * Which part of the privacy request screen to show (GOO-668 C3), decided here so the screen only
 * renders. Pure, and covered in full.
 */
import type { PrivacyRequestFailure, PrivacyRequestKind } from '../supabase/privacyRequestRpc';
import type { Account } from './accountAuth';

/**
 * Why the form is not shown: a server answer, or `account_unreadable`, a local failure to read
 * any session at all, which is neither "no journal" nor a network problem.
 */
export type PrivacyRequestBlock = PrivacyRequestFailure | 'account_unreadable';

export type PrivacyRequestPanel =
  | { kind: 'loading' }
  /** No form: the screen can only explain why, and (mostly) offer email. */
  | { kind: 'blocked'; failure: PrivacyRequestBlock }
  | { kind: 'form' };

export interface PrivacyRequestPanelInput {
  loading: boolean;
  /** The account itself could not be read, so whether there is a server account is unknown. */
  accountUnreadable: boolean;
  /** The uid the screen read. Absent means no server account on this device. */
  uid: string | null | undefined;
  /** Why the list of past requests could not be read, if it could not. */
  listFailure: PrivacyRequestFailure | null;
}

/**
 * A list failure blocks the form only when it says the form cannot work either: the server lacks
 * the RPCs, the session moved, or there is no session. A plain failed read leaves the form up, so
 * a flaky connection never stands between a person and filing their request.
 */
export function privacyRequestPanel({ loading, accountUnreadable, uid, listFailure }: PrivacyRequestPanelInput): PrivacyRequestPanel {
  if (loading) return { kind: 'loading' };
  // Not no_session: telling someone whose account read failed that they have no journal is false.
  if (accountUnreadable) return { kind: 'blocked', failure: 'account_unreadable' };
  if (!uid) return { kind: 'blocked', failure: 'no_session' };
  if (listFailure !== null && listFailure !== 'failed' && listFailure !== 'rate_limited') {
    return { kind: 'blocked', failure: listFailure };
  }
  return { kind: 'form' };
}

/**
 * getAccount() never throws. When neither getUser() nor getSession() can be read it returns an
 * identity-unknown account with no uid, which must not be read as "this device has no journal".
 */
export function accountIsUnreadable(account: Account): boolean {
  return account.identityUnknown === true && !account.uid;
}

/** Whether a blocked card offers a retry: only where trying again could work. */
export function blockedOffersRetry(block: PrivacyRequestBlock): boolean {
  return block === 'account_unreadable' || block === 'failed';
}

export function canSendPrivacyRequest(kind: PrivacyRequestKind | null, sending: boolean): kind is PrivacyRequestKind {
  return kind !== null && !sending;
}

/**
 * Whether to re-read the list after a submit failed. Yes where a request may already be on record
 * (a refused sixth one means five are there; a lost response may have been a filed request), so
 * the person sees it rather than sending it again. No where the read would fail the same way.
 */
export function reloadAfterSubmitFailure(failure: PrivacyRequestFailure): boolean {
  return failure === 'rate_limited' || failure === 'failed';
}
