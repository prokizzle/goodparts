/**
 * The in-app security notice (GOO-913): read the live notice for this app and record that the
 * account has read it, through `current_security_notice` and `ack_security_notice` (backend
 * migration 20261002000003).
 *
 * Neither function throws: every outcome comes back as a typed {@link SecurityNoticeResult} and
 * the banner's reducer switches on it.
 *
 * OLD SERVERS. The app ships independently of the backend: an OTA can reach a device before the
 * migration has applied. A missing function is then `unavailable`, and the banner shows nothing.
 * The read runs on every launch and foreground, so an old server is a breadcrumb only, never a
 * Sentry event, and so is a dropped connection on either call (the hook retries it); anything
 * else unexpected is reported. The ack can only be reached after the read
 * found a notice, and both RPCs ship in one migration, so an `unavailable` ack is reported too.
 */
import * as Sentry from '@sentry/react-native';
import { supabase, requireSupabaseSession } from './config';
import { withExpectedCaller } from './expectedCaller';
import {
  isTransportError,
  parseAckedAt,
  parseCurrentSecurityNotice,
  securityNoticeFailure,
  securityNoticeServerMessage,
  type SecurityNotice,
  type SecurityNoticeFailure,
  type SecurityNoticeResult,
} from './securityNoticeRpc';

/** This build's app, as the server's `security_notices.app` names it. */
export const SECURITY_NOTICE_APP = 'goodparts';

type Flow = 'fetchCurrentSecurityNotice' | 'acknowledgeSecurityNotice';

function breadcrumb(flow: Flow, message: string): void {
  Sentry.addBreadcrumb({ category: 'security-notice', message, level: 'info', data: { flow } });
}

function report(flow: Flow, failure: SecurityNoticeFailure, error: unknown): void {
  if (failure === 'unavailable' && flow === 'fetchCurrentSecurityNotice') {
    breadcrumb(flow, 'server has no security notice RPC yet');
    return;
  }
  if (failure !== 'unavailable' && failure !== 'failed') return;
  if (failure === 'failed' && isTransportError(error)) {
    // Offline, or the connection dropped: the hook retries, and it is not a bug.
    breadcrumb(flow, 'no connection to the server');
    return;
  }
  Sentry.captureException(
    error instanceof Error ? error : new Error(`${flow}: ${securityNoticeServerMessage(error) ?? 'unknown error'}`),
    { tags: { flow, reason: failure === 'unavailable' ? 'missing_rpc' : 'failed' } },
  );
}

async function call<T>(
  flow: Flow,
  run: () => PromiseLike<{ data: unknown; error: unknown }>,
  parse: (data: unknown) => T | null,
): Promise<SecurityNoticeResult<T>> {
  try {
    await requireSupabaseSession();
    const { data, error } = await run();
    if (error) {
      const failure = securityNoticeFailure(error);
      report(flow, failure, error);
      return { ok: false, failure };
    }
    const value = parse(data);
    if (value === null) {
      report(flow, 'failed', new Error(`${flow} returned a response this build cannot read`));
      return { ok: false, failure: 'failed' };
    }
    return { ok: true, value };
  } catch (error) {
    const failure = securityNoticeFailure(error);
    report(flow, failure, error);
    return { ok: false, failure };
  }
}

/** The live notice for this app, or null when there is none, for the account the caller states. */
export async function fetchCurrentSecurityNotice(
  expectedUid: string,
): Promise<SecurityNoticeResult<SecurityNotice | null>> {
  const result = await call(
    'fetchCurrentSecurityNotice',
    () =>
      withExpectedCaller(supabase.rpc('current_security_notice', { p_app: SECURITY_NOTICE_APP }), expectedUid),
    parseCurrentSecurityNotice,
  );
  return result.ok ? { ok: true, value: result.value.notice } : result;
}

/** Records that the stated account has read the notice; resolves to when the server recorded it. */
export function acknowledgeSecurityNotice(
  noticeId: number,
  expectedUid: string,
): Promise<SecurityNoticeResult<string>> {
  return call(
    'acknowledgeSecurityNotice',
    () => withExpectedCaller(supabase.rpc('ack_security_notice', { p_notice_id: noticeId }), expectedUid),
    parseAckedAt,
  );
}
