/**
 * The account export (GOO-892, GOO-668 C4): the whole account as the server holds it. It replaces
 * serialising the store, which held only what the app had loaded and so could not answer an access
 * request. Since GOO-1034 PR4 it comes only from the vault's /export, which opens every sealed
 * value (GOO-1153); the direct `export_account_data` call is gone, as it returns sealed values shut.
 *
 * Never throws: the screen switches on the typed {@link AccountExportResult}, as the privacy
 * request screen does (privacyRequests.ts has why).
 *
 * Every `unavailable` and `failed` is reported to Sentry, so the path stays visible; a vault that
 * is switched off is tagged apart. There is deliberately no fallback to the local copy: a partial
 * file presented as "your data" is the gap this replaces.
 */
import * as Sentry from '@sentry/react-native';
import { requireSupabaseSession } from './config';
import { isVaultUnavailable, vaultPost } from '../vault/vaultClient';
import {
  accountExportFailure,
  parseAccountExport,
  serverMessage,
  type AccountExportFailure,
  type AccountExportResult,
} from './accountExportRpc';

const FLOW = 'fetchAccountExport';

function reportUnusual(failure: AccountExportFailure, error: unknown): void {
  if (failure !== 'unavailable' && failure !== 'failed') return;
  Sentry.captureException(error instanceof Error ? error : new Error(`${FLOW}: ${serverMessage(error) ?? 'unknown error'}`), {
    tags: { flow: FLOW, reason: failureReason(failure, error) },
  });
}

function failureReason(failure: AccountExportFailure, error: unknown): string {
  if (failure === 'unavailable') return 'missing_rpc';
  return isVaultUnavailable(error) ? 'vault_unavailable' : 'failed';
}

/** The export of the account the screen showed, refused if the session has moved since. */
export async function fetchAccountExport(expectedUid: string): Promise<AccountExportResult> {
  try {
    await requireSupabaseSession();
    // A read, though a POST: held to vault_reads.
    const data = await vaultPost<unknown>('/export', {}, expectedUid, 'vault_reads');
    const result = parseAccountExport(data, expectedUid);
    if (!result.ok) reportUnusual(result.failure, new Error(`${FLOW} returned a response this build cannot read`));
    return result;
  } catch (error) {
    const failure = accountExportFailure(error);
    reportUnusual(failure, error);
    return { ok: false, failure };
  }
}
