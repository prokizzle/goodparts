/**
 * The server's kill switches (GOO-1019), read through `current_kill_switches(p_app)` (backend
 * migration 20261010003000; runbook backend/docs/kill-switches.md). Each row is (key, enabled),
 * and `enabled = false` turns that feature off.
 *
 * Never throws: every outcome comes back as a typed {@link KillSwitchRead}, which
 * services/killSwitches.ts applies.
 *
 *   read         the rows the server returned. A key it left out is absent, and reads as on.
 *   unavailable  the server has no such RPC (an OTA ahead of the migration): no switches, all on.
 *   failed       anything else: the network, the session, a response this build cannot read.
 *                The app keeps the last switches it read.
 *
 * The read runs at launch, on every foreground and on every reconnect, so an old server and a
 * dropped connection are breadcrumbs, never Sentry events. Anything else unexpected is reported.
 */
import * as Sentry from '@sentry/react-native';
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import { commonRpcFailure, rpcServerMessage } from './rpcFailure';
import { isTransportError } from '../utils/errors';
import { KILL_SWITCH_APP, parseKillSwitchRows, type KillSwitchRead } from './killSwitchRpc';

const FAILED: KillSwitchRead = { kind: 'failed' };

function breadcrumb(message: string): void {
  Sentry.addBreadcrumb({ category: 'kill-switches', message, level: 'info' });
}

/** Maps an error from the call, a PostgREST error or a thrown one, to a read, and reports it. */
function readForError(error: unknown): KillSwitchRead {
  const common = commonRpcFailure(error, []);
  if (common === 'unavailable') {
    breadcrumb('server has no kill switch RPC yet');
    return { kind: 'unavailable' };
  }
  if (common !== null) {
    // No session yet, or it moved under the call: the next read answers.
    breadcrumb(`kill switch read skipped: ${common}`);
    return FAILED;
  }
  if (isTransportError(error)) {
    breadcrumb('no connection to the server');
    return FAILED;
  }
  Sentry.captureException(
    error instanceof Error ? error : new Error(`fetchKillSwitches: ${rpcServerMessage(error) ?? 'unknown error'}`),
    { tags: { flow: 'fetchKillSwitches' } },
  );
  return FAILED;
}

/** This app's kill switches, for the account the caller states. */
export async function fetchKillSwitches(expectedUid: string): Promise<KillSwitchRead> {
  try {
    await requireSupabaseSession();
    const { data, error } = await withExpectedCaller(
      supabase.rpc('current_kill_switches', { p_app: KILL_SWITCH_APP }),
      expectedUid,
    );
    if (error) return readForError(error);
    const rows = parseKillSwitchRows(data);
    if (rows === null) {
      Sentry.captureException(new Error('fetchKillSwitches returned a response this build cannot read'), {
        tags: { flow: 'fetchKillSwitches' },
      });
      return FAILED;
    }
    return { kind: 'read', rows };
  } catch (error) {
    return readForError(error);
  }
}
