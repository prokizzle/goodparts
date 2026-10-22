/**
 * The account export (GOO-892, GOO-668 C4): the whole account as the server holds it, through
 * `export_account_data` (backend migration 20261002000009). It replaces serialising the store,
 * which held only what the app had loaded and so could not answer an access request.
 *
 * Never throws: the screen switches on the typed {@link AccountExportResult}, as the privacy
 * request screen does (privacyRequests.ts has why).
 *
 * OLD SERVERS. The app ships independently of the backend, so an OTA can reach a device before
 * the migration has applied. A missing function is `unavailable`, reported to Sentry each time so
 * the compatibility path stays visible. There is deliberately no fallback to the local copy: a
 * partial file presented as "your data" is the gap this replaces.
 */
import * as Sentry from '@sentry/react-native';
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { vaultPost, vaultReadsOn } from '../vault/vaultClient';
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
    tags: { flow: FLOW, reason: failure === 'unavailable' ? 'missing_rpc' : 'failed' },
  });
}

/** The export of the account the screen showed, refused if the session has moved since. */
export async function fetchAccountExport(expectedUid: string): Promise<AccountExportResult> {
  try {
    await requireSupabaseSession();
    let data: unknown;
    if (vaultReadsOn()) {
      // The vault opens every sealed value, so the document is complete (GOO-1153, GOO-1034).
      data = await vaultPost<unknown>('/export', {}, expectedUid);
    } else {
      const answer = await withExpectedCaller(supabase.rpc('export_account_data'), expectedUid);
      if (answer.error) {
        const failure = accountExportFailure(answer.error);
        reportUnusual(failure, answer.error);
        return { ok: false, failure };
      }
      data = answer.data;
    }
    const result = parseAccountExport(data, expectedUid);
    if (!result.ok) reportUnusual(result.failure, new Error(`${FLOW} returned a response this build cannot read`));
    return result;
  } catch (error) {
    const failure = accountExportFailure(error);
    reportUnusual(failure, error);
    return { ok: false, failure };
  }
}
