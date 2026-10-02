/**
 * The pure half of Settings' "Disconnect ChatGPT" (GOO-901): reading Supabase Auth's OAuth grant
 * list, classifying its refusals, the card's copy, and the record of a disconnect the consent
 * ledger has not acknowledged yet.
 *
 * Every OAuth grant on a GoodParts account is a ChatGPT connection: the connector is the only OAuth
 * client, and ChatGPT registers itself dynamically, so one account can hold grants from several
 * client ids. Nothing here names a client id.
 */
import type { LedgerFailure } from './consentLedgerState';

/** One active OAuth grant, as Auth's `GET /user/oauth/grants` lists it. */
export interface ChatGptGrant {
  readonly clientId: string;
  readonly clientName: string;
  readonly grantedAt: string;
}

/**
 * Why a grant call failed:
 * - `no_grant`: Auth holds no active grant for that client (404 `oauth_consent_not_found`). For a
 *   revoke this is success: the connection is already gone.
 * - `feature_disabled`: the OAuth server is off, so nothing can be connected.
 * - `session`: the app has no session, or Auth no longer holds it.
 * - `transient`: anything else, including no network.
 */
export type GrantFailure = 'no_grant' | 'feature_disabled' | 'session' | 'transient';

/** How a disconnect ended, for the card's message. */
export type DisconnectOutcome = 'disconnected' | 'disconnected_unrecorded' | 'partial' | 'failed' | 'account_changed';

const DEFAULT_CLIENT_NAME = 'ChatGPT';

const CAPABILITY = 'ChatGPT can read your journal and save reflections you approve.';

/**
 * The card's copy. There is no line for an account without a connection, or for a list that could
 * not be read: the connector is off (GOO-862), so the card appears only to an account Auth lists a
 * grant for, and otherwise says nothing about ChatGPT at all.
 */
export const CHATGPT_COPY = {
  heading: 'ChatGPT',
  busy: 'Disconnecting ChatGPT',
  disconnect: 'Disconnect ChatGPT',
  confirmTitle: 'Disconnect ChatGPT?',
  // The connector asks Auth on every call (goodparts-web session-gate.ts), so the stop is
  // immediate for ChatGPT, not at the access token's expiry. A token used outside the connector
  // (straight against PostgREST) still works until it expires, up to an hour: decision 023.
  // ChatGPT itself only reads through the connector, which is what this sentence describes.
  confirmBody:
    'ChatGPT will stop reading your journal and saving reflections right away. Your GoodParts journal isn’t changed, and anything already in your ChatGPT conversations stays with OpenAI; delete it in ChatGPT. You can reconnect later from ChatGPT.',
  confirmCancel: 'Cancel',
  confirmAction: 'Disconnect',
} as const;

const OUTCOME_COPY: Readonly<Record<DisconnectOutcome, { message: string; isError: boolean }>> = {
  disconnected: { message: 'ChatGPT is disconnected.', isError: false },
  disconnected_unrecorded: {
    message: 'ChatGPT is disconnected. We couldn’t save a record of it yet and will try again.',
    isError: false,
  },
  partial: {
    message: 'Couldn’t disconnect every ChatGPT connection. Some connections were disconnected; try again to finish.',
    isError: true,
  },
  failed: { message: 'Couldn’t disconnect ChatGPT. Nothing changed. Check your connection and try again.', isError: true },
  account_changed: { message: 'You’re signed in to a different account now. Nothing was disconnected.', isError: true },
};

function unreadable(): Error {
  return new Error('The ChatGPT connection list was unreadable');
}

function isTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function toGrant(row: unknown): ChatGptGrant {
  if (typeof row !== 'object' || row === null) throw unreadable();
  const { client, granted_at: grantedAt } = row as { client?: unknown; granted_at?: unknown };
  if (typeof client !== 'object' || client === null) throw unreadable();
  const { id, name } = client as { id?: unknown; name?: unknown };
  if (typeof id !== 'string' || id.length === 0 || !isTimestamp(grantedAt)) throw unreadable();
  return { clientId: id, clientName: typeof name === 'string' && name.length > 0 ? name : DEFAULT_CLIENT_NAME, grantedAt };
}

/**
 * Auth's grant list. An answer this build cannot read throws rather than reading as "not
 * connected": that would hide a live connection behind the one state that offers no Disconnect.
 */
export function parseGrants(data: unknown): ChatGptGrant[] {
  if (!Array.isArray(data)) throw unreadable();
  return data.map(toGrant);
}

/** Classify an error from Auth's grant endpoints (an AuthApiError carries `code` and `status`). */
export function classifyGrantError(error: unknown): GrantFailure {
  if (typeof error !== 'object' || error === null) return 'transient';
  const { code, name } = error as { code?: unknown; name?: unknown };
  if (code === 'oauth_consent_not_found') return 'no_grant';
  if (code === 'feature_disabled') return 'feature_disabled';
  if (code === 'session_not_found' || name === 'AuthSessionMissingError') return 'session';
  return 'transient';
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

/** The card's status line for the grants Auth listed; the card shows it only for one or more. */
export function connectionStatusCopy(grants: readonly [ChatGptGrant, ...ChatGptGrant[]]): string {
  const first = grants.reduce((earliest, g) => (Date.parse(g.grantedAt) < Date.parse(earliest.grantedAt) ? g : earliest));
  const since = formatDate(first.grantedAt);
  if (grants.length === 1) return `Connected since ${since}. ${CAPABILITY}`;
  return `${grants.length} ChatGPT connections, since ${since}. ${CAPABILITY}`;
}

/** What the card says after a disconnect, and whether it is an error. */
export function disconnectOutcomeCopy(outcome: DisconnectOutcome): { message: string; isError: boolean } {
  return OUTCOME_COPY[outcome];
}

/**
 * Disconnects Auth has applied and the consent ledger has not acknowledged, by account: the device
 * time the disconnect was noted. A local marker only, never sent: the server reads its cutoff from
 * Auth's own revoke times, so a device clock cannot decide which ledger rows close.
 */
export type PendingRevokes = Readonly<Record<string, string>>;

export function parsePendingRevokes(raw: string | null): PendingRevokes {
  if (raw === null) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => isTimestamp(entry[1])));
}

export function serializePendingRevokes(pending: PendingRevokes): string {
  return JSON.stringify(pending);
}

export function pendingRevokeFor(pending: PendingRevokes, uid: string): string | null {
  return pending[uid] ?? null;
}

/** Notes a revoke for `uid`, keeping the later of two, so clearing the earlier keeps the later. */
export function withPendingRevoke(pending: PendingRevokes, uid: string, at: string): PendingRevokes {
  const existing = pending[uid];
  if (existing !== undefined && Date.parse(existing) >= Date.parse(at)) return pending;
  return { ...pending, [uid]: at };
}

export function withoutPendingRevoke(pending: PendingRevokes, uid: string): PendingRevokes {
  return Object.fromEntries(Object.entries(pending).filter(([key]) => key !== uid));
}

/**
 * What to do with a pending ledger record after a failed send:
 * - `transient`: try again on the next load, quietly.
 * - `missing_rpc`: a bundle running ahead of its migration (or a rolled-back backend). Expected until
 *   the migration lands, so keep it and do not report it on every load.
 * - `rejected` / `withdrawn`: the server refused the record itself, and resending cannot change
 *   that. Report it once and drop the record so it is not retried on every load.
 */
export function pendingLedgerAction(failure: LedgerFailure): { keep: boolean; report: boolean } {
  if (failure === 'transient' || failure === 'missing_rpc') return { keep: true, report: false };
  return { keep: false, report: true };
}

const ACCOUNT_CHANGED = 'session_mismatch';

/**
 * The error a load throws when the session is no longer the account the screen showed. The card
 * hides itself on it, as on any failed load; it is named for the logs.
 */
export function accountChangedError(): Error & { readonly accountChanged: true } {
  return Object.assign(new Error(ACCOUNT_CHANGED), { accountChanged: true as const });
}
