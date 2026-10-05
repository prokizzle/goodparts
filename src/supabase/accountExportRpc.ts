/**
 * The pure half of the account export (GOO-892, GOO-668 C4): the response check and the error
 * mapping for `export_account_data` (backend migration 20261002000009). No client, no I/O:
 * accountExport.ts makes the call.
 *
 * The server owns the document's shape. The app writes it to the file as it came, so this checks
 * only what makes it the right document: its format, a version, and that it is the account the
 * screen asked for. Its sections are not re-validated or rebuilt here; a field this build does
 * not know is still the person's data and still belongs in their copy.
 */
import { commonRpcFailure, rpcServerMessage } from './rpcFailure';

export { rpcServerMessage as serverMessage } from './rpcFailure';

/** The `format` field the server stamps on every export. */
export const ACCOUNT_EXPORT_FORMAT = 'goodparts-account-export';

/**
 * Why there is no export to write.
 *
 *   unavailable      the server does not have the RPC yet.
 *   session_changed  the account changed, was claimed or was deleted under the screen.
 *   no_session       no server account on this device.
 *   failed           anything else, including a response this build cannot read.
 */
export type AccountExportFailure = 'unavailable' | 'session_changed' | 'no_session' | 'failed';

export type AccountExportResult =
  | { ok: true; document: Record<string, unknown> }
  | { ok: false; failure: AccountExportFailure };

/** The server's refusal codes, as raised by the migration. */
/** The account is gone: claimed into a signed-in one, or deleted, after the screen read it. */
const SESSION_CHANGE_MESSAGES = ['account_claimed'] as const;

/** Maps any error from the call, a PostgREST error or a thrown one, to what the screen does. */
export function accountExportFailure(error: unknown): AccountExportFailure {
  const commonFailure = commonRpcFailure(error, SESSION_CHANGE_MESSAGES);
  if (commonFailure) return commonFailure;
  const message = rpcServerMessage(error);
  return 'failed';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The document, when it is an export of `expectedUid`'s account. A later format_version is
 * accepted: the file is the server's, and refusing it would leave an older build with no export
 * at all.
 */
export function parseAccountExport(data: unknown, expectedUid: string): AccountExportResult {
  if (!isRecord(data) || data.format !== ACCOUNT_EXPORT_FORMAT) return { ok: false, failure: 'failed' };
  const version = data.format_version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return { ok: false, failure: 'failed' };
  if (!isRecord(data.account) || typeof data.account.id !== 'string') return { ok: false, failure: 'failed' };
  if (!Array.isArray(data.entries)) return { ok: false, failure: 'failed' };
  // The server reads auth.uid() and asserts the expected caller, so this cannot differ unless
  // something between them is wrong. A file of another account's journal is never written.
  if (data.account.id !== expectedUid) return { ok: false, failure: 'session_changed' };
  return { ok: true, document: data };
}
