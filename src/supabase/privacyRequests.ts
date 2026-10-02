/**
 * In-app privacy requests (GOO-668 C3): file one against the caller's own account and read the
 * account's past requests, through `submit_rights_request` and `my_rights_requests`
 * (backend migration 20261001000008).
 *
 * Neither function throws. The screen has exactly one thing to do with each outcome, so every
 * result comes back as a typed {@link PrivacyRequestResult} and the screen switches on it; a
 * thrown error would put the mapping back in the component, where it cannot be covered.
 *
 * OLD SERVERS. The app ships independently of the backend (root CLAUDE.md, "What the fold did NOT
 * change"): an OTA can reach a device before the migration has applied, and an install can be
 * pointed at a database that never ran it. A missing function is then `unavailable`, which the
 * screen answers with the email route that has always existed, rather than a generic failure the
 * person would retry forever. Reported to Sentry each time, as the withdrawal fallback is, so the
 * compatibility path is visible until it can be deleted.
 */
import * as Sentry from '@sentry/react-native';
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import {
  parsePrivacyRequestList,
  parsePrivacyRequestReceipt,
  privacyRequestFailure,
  serverMessage,
  type PrivacyRequestFailure,
  type PrivacyRequestKind,
  type PrivacyRequestReceipt,
  type PrivacyRequestResult,
  type PrivacyRequestSummary,
} from './privacyRequestRpc';

function reportUnusual(flow: string, failure: PrivacyRequestFailure, error: unknown): void {
  if (failure !== 'unavailable' && failure !== 'failed') return;
  Sentry.captureException(error instanceof Error ? error : new Error(`${flow}: ${serverMessage(error) ?? 'unknown error'}`), {
    tags: { flow, reason: failure === 'unavailable' ? 'missing_rpc' : 'failed' },
  });
}

async function call<T>(
  flow: string,
  run: () => PromiseLike<{ data: unknown; error: unknown }>,
  parse: (data: unknown) => T | null,
): Promise<PrivacyRequestResult<T>> {
  try {
    await requireSupabaseSession();
    const { data, error } = await run();
    if (error) {
      const failure = privacyRequestFailure(error);
      reportUnusual(flow, failure, error);
      return { ok: false, failure };
    }
    const value = parse(data);
    if (value === null) {
      reportUnusual(flow, 'failed', new Error(`${flow} returned a response this build cannot read`));
      return { ok: false, failure: 'failed' };
    }
    return { ok: true, value };
  } catch (error) {
    const failure = privacyRequestFailure(error);
    reportUnusual(flow, failure, error);
    return { ok: false, failure };
  }
}

/** Files a request for the account the screen showed, refused if the session has moved since. */
export function submitPrivacyRequest(
  kind: PrivacyRequestKind,
  expectedUid: string,
): Promise<PrivacyRequestResult<PrivacyRequestReceipt>> {
  return call(
    'submitPrivacyRequest',
    () => withExpectedCaller(supabase.rpc('submit_rights_request', { p_kind: kind }), expectedUid),
    parsePrivacyRequestReceipt,
  );
}

/** The account's own requests, newest first. */
export function listPrivacyRequests(expectedUid: string): Promise<PrivacyRequestResult<PrivacyRequestSummary[]>> {
  return call(
    'listPrivacyRequests',
    () => withExpectedCaller(supabase.rpc('my_rights_requests'), expectedUid),
    parsePrivacyRequestList,
  );
}
