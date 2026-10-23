/** Account-wide withdrawal of processing (GOO-683..686). Split out of journal.ts (GOO-743); import from './journal'. */
import * as Sentry from '@sentry/react-native';
import { supabase, requireSupabaseSession } from './config';
import { SESSION_MISMATCH, withExpectedCaller } from './expectedCaller';
import { isMissingRpcError } from './schemaErrors';
import { fromPostgrestError } from '../utils/errors';
import type { ProcessingWithdrawal, WithdrawalScope } from '../services/processingWithdrawalState';

/** The caller's withdrawal history; the server remains authoritative over local consent. */
export async function currentProcessingWithdrawals(expectedUid?: string | null): Promise<ProcessingWithdrawal[]> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('current_processing_withdrawals'),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  if (!Array.isArray(data)) throw new Error('current_processing_withdrawals returned an unexpected response');
  return data
    .filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
    .flatMap((row) => {
      const scope = row.scope;
      if (scope !== 'collection' && scope !== 'optional_sharing') return [];
      if (typeof row.requested_at !== 'string' || (row.effective_at !== null && typeof row.effective_at !== 'string')) return [];
      return [{
        scope,
        requestedAt: row.requested_at,
        requestedBy: typeof row.requested_by === 'string' ? row.requested_by : 'unknown',
        effectiveAt: row.effective_at,
        reinstatedAt: typeof row.reinstated_at === 'string' ? row.reinstated_at : null,
      }];
    });
}

/**
 * One row of either withdrawal RPC, normalized into an ACTIVE episode.
 *
 * Shared by the primary read and the compatibility fallback on purpose: two hand-written
 * mappings would be two chances for the two paths to disagree about what counts as an
 * episode, which is the failure a privacy gate can least afford.
 *
 * A row this build cannot READ throws, rather than being dropped. What comes back from here
 * decides whether a take's audio goes to the cloud (`hasCloudConsentForTake`), so a dropped
 * row is not an absence — it is the verdict "no withdrawal", inferred from a response this
 * code just proved it could not parse, and it is the one verdict that resumes collecting. A
 * schema-mismatched answer such as `[{}]` has to reach the caller the way a failed read does:
 * as a lookup that could not be completed. Every caller already fails closed on that.
 *
 * A row that IS readable but names a scope this build does not know is the one case that is
 * still dropped, and that line is a real distinction rather than a hedge:
 *
 *   it cannot change the answer — every caller asks about a NAMED scope
 *     (`activeProcessingWithdrawal(rows, 'collection')`), so a row that is legibly some OTHER
 *     scope never contributed to that answer and dropping it does not move it. A row whose
 *     scope cannot be read is the opposite case: it MIGHT be the scope being asked about,
 *     which is exactly why it throws.
 *   refusing would be the outage, not the safeguard — the app ships independently of the
 *     backend (root CLAUDE.md, "What the fold did NOT change"), so a migration that adds a
 *     third scope reaches databases this bundle is still reading. Throwing on it would park
 *     every cloud take and blank the privacy screen for every account holding one, which is
 *     the same failure the missing-RPC fallback below exists to avoid.
 *
 * Not reported, unlike that fallback: a missing RPC is a deploy window that should close, so
 * seeing each occurrence is how it gets removed. An unrecognized scope is the steady state of
 * an old bundle, and reporting it on every read of every affected account would be noise.
 */
function toActiveWithdrawal(rpc: string, row: unknown): ProcessingWithdrawal[] {
  if (typeof row !== 'object' || row === null) throw unreadableWithdrawalRow(rpc);
  const r = row as Record<string, unknown>;
  if (typeof r.scope !== 'string' || typeof r.requested_at !== 'string') throw unreadableWithdrawalRow(rpc);
  if (r.scope !== 'collection' && r.scope !== 'optional_sharing') return [];
  return [{
    scope: r.scope,
    requestedAt: r.requested_at,
    requestedBy: typeof r.requested_by === 'string' ? r.requested_by : 'unknown',
    effectiveAt: typeof r.effective_at === 'string' ? r.effective_at : null,
    reinstatedAt: null,
  }];
}

/** Same class of refusal as the non-array checks, one level in: the answer is unverifiable. */
function unreadableWithdrawalRow(rpc: string): Error {
  return new Error(`${rpc} returned a row this build cannot read`);
}

/**
 * The most active episodes the fallback will accept as a COMPLETE answer.
 *
 * `processing_withdrawals` carries a partial unique index on `(user_id, app, scope) where
 * reinstated_at is null` (20261002000008, GOO-836; `(user_id, scope)` before it), and
 * `current_processing_withdrawals()` returns GoodParts' episodes only, so the answer holds at
 * most one active episode per scope — two in all. PostgREST truncates any response at `db-max-rows`
 * (backend/supabase/config.toml sets `max_rows = 1000`) and says nothing about having done
 * so, which makes a full page indistinguishable from a page that merely ran out of rows.
 * Bounding the request far below that cap turns the ambiguity into an assertion that can
 * actually fail: an answer that fills this is a database that is not the shape this code
 * believes in, and a gate must refuse rather than guess.
 */
const ACTIVE_WITHDRAWAL_FALLBACK_LIMIT = 8;

/** The rejection shape journal.ts already uses for a caller/session disagreement. */
function sessionMismatch(): Error {
  return Object.assign(new Error(SESSION_MISMATCH), { code: '28000' });
}

/**
 * The session this fallback is allowed to read under, asserted rather than assumed.
 *
 * `current_processing_withdrawals()` takes its account from `auth.uid()` and — unlike
 * `active_processing_withdrawals(uuid)` — never calls `assert_expected_caller`, so the
 * expected-UID header this client sends is NOT enforced on this path. Only the client can
 * close that: if a sign-in completes around this read, the rows describe the replacement
 * account, and answering a gate about one account with another account's rows is wrong in
 * both directions. Asked before the read so nothing is sent under the wrong session, and
 * again after it because that is the window the read itself occupies.
 */
async function assertFallbackCaller(
  expectedUid: string | null | undefined,
  pinnedUid: string | null,
): Promise<string> {
  const uid = await requireSupabaseSession();
  if (expectedUid && uid !== expectedUid) throw sessionMismatch();
  if (pinnedUid !== null && uid !== pinnedUid) throw sessionMismatch();
  return uid;
}

/**
 * Active episodes read off the OLDER `current_processing_withdrawals`, for a database that
 * does not have `active_processing_withdrawals(uuid)` yet.
 *
 * That RPC returns HISTORY, which is why this cannot be the naive "read it and filter".
 * Three things have to hold before its answer may be treated as "these are the active
 * episodes for this account", and each one throws when it does not:
 *
 *   the right account   — see {@link assertFallbackCaller}.
 *   active, not history — `reinstated_at is null` is pushed to the SERVER. Filtering on the
 *                         client filters what survived the response cap, and the live
 *                         episode is the OLDEST row of an account with a long history, so
 *                         it is exactly the one `order by requested_at desc` drops first.
 *                         A returned row that is reinstated anyway means the filter did not
 *                         apply, so what came back is history and cannot be read as active.
 *   complete, not a page — see {@link ACTIVE_WITHDRAWAL_FALLBACK_LIMIT}.
 */
async function activeWithdrawalsFromHistory(expectedUid?: string | null): Promise<ProcessingWithdrawal[]> {
  const pinned = await assertFallbackCaller(expectedUid, null);
  const { data, error } = await withExpectedCaller(
    supabase
      .rpc('current_processing_withdrawals')
      .is('reinstated_at', null)
      .limit(ACTIVE_WITHDRAWAL_FALLBACK_LIMIT),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  if (!Array.isArray(data)) throw new Error('current_processing_withdrawals returned an unexpected response');
  if (data.length >= ACTIVE_WITHDRAWAL_FALLBACK_LIMIT) {
    throw new Error('current_processing_withdrawals returned a possibly truncated answer');
  }
  if (data.some((row) => typeof row === 'object' && row !== null && (row as { reinstated_at?: unknown }).reinstated_at != null)) {
    throw new Error('current_processing_withdrawals ignored the active-episode filter');
  }
  await assertFallbackCaller(expectedUid, pinned);
  return data.flatMap((row) => toActiveWithdrawal('current_processing_withdrawals', row));
}

/**
 * Active episodes only; used by processing gates where history pagination is unsafe.
 *
 * A lookup failure throws, and every caller fails closed on it: answering "not withdrawn"
 * when the read failed would keep collecting.
 *
 * The one exception is the function not being there at all. `active_processing_withdrawals`
 * is created by this change's own migration, and the app ships independently of the backend
 * (root CLAUDE.md, "What the fold did NOT change") -- an OTA reaching devices ahead of the
 * migration, or an install still on this bundle after a rollback, would otherwise throw here
 * on every call: `hasCloudConsentForTake` parks every cloud transcription and the privacy
 * controls cannot render at all. That is an outage, not a safeguard.
 *
 * The fallback asks the older `current_processing_withdrawals`, which has existed since
 * 20260920000020. Answering the empty list instead would be fail-OPEN on a privacy gate:
 * `processing_withdrawals` rows predate this migration, so a withdrawal really can be active
 * on a database that lacks the new RPC, and claiming otherwise would resume collecting for
 * exactly the account that asked us to stop.
 *
 * But an older RPC is not automatically a weaker one that we accept because it is all there
 * is. `current_processing_withdrawals` answers a DIFFERENT question — capped history, taken
 * from `auth.uid()` with no `assert_expected_caller` — and its answer only becomes an answer
 * to THIS question under the conditions {@link activeWithdrawalsFromHistory} enforces. Where
 * they do not hold it throws, like any other failed lookup, and every caller fails closed.
 * "The RPC is missing" never resolves to "not withdrawn", and neither does a read this code
 * cannot show to be complete, nor a row it cannot read ({@link toActiveWithdrawal}).
 *
 * Reported on every occurrence rather than counted quietly: a compatibility path nobody can
 * see is one nobody removes, and the same report distinguishes "the migration has not landed"
 * from "the RPC is broken" in an incident. Same shape and same code allowlist as the web
 * surface's `refuseWithdrawnAccount` (apps/goodparts-web/src/lib/oauth.ts).
 */
export async function activeProcessingWithdrawals(expectedUid?: string | null): Promise<ProcessingWithdrawal[]> {
  await requireSupabaseSession();
  // The status rides along for fromPostgrestError's all-empty case (goodparts-ao0).
  const { data, error, status } = await withExpectedCaller(
    supabase.rpc('active_processing_withdrawals', { p_expected_uid: expectedUid ?? null }),
    expectedUid,
  );
  if (error) {
    if (!isMissingRpcError(error)) throw fromPostgrestError(error, status);
    Sentry.captureException(fromPostgrestError(error, status), {
      tags: { flow: 'activeProcessingWithdrawals', reason: 'missing_rpc' },
    });
    return activeWithdrawalsFromHistory(expectedUid);
  }
  if (!Array.isArray(data)) throw new Error('active_processing_withdrawals returned an unexpected response');
  return data.flatMap((row) => toActiveWithdrawal('active_processing_withdrawals', row));
}

export async function withdrawAccountProcessing(
  scope: WithdrawalScope,
  expectedUid?: string | null,
): Promise<string> {
  await requireSupabaseSession();
  const { data, error } = await withExpectedCaller(
    supabase.rpc('withdraw_account_processing', { p_scope: scope }),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
  if (typeof data !== 'string') throw new Error('withdraw_account_processing returned an unexpected response');
  return data;
}

export async function reinstateAccountProcessing(
  scope: WithdrawalScope,
  expectedUid?: string | null,
): Promise<void> {
  await requireSupabaseSession();
  const { error } = await withExpectedCaller(
    supabase.rpc('reinstate_account_processing', { p_scope: scope }),
    expectedUid,
  );
  if (error) throw fromPostgrestError(error);
}
