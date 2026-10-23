import * as Sentry from '@sentry/react-native';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../config', () => ({
  supabase: { rpc: jest.fn() },
  requireSupabaseSession: jest.fn().mockResolvedValue('u1'),
}));

import { requireSupabaseSession, supabase } from '../config';
import { EXPECTED_CALLER_HEADER, SESSION_MISMATCH } from '../expectedCaller';
import { activeProcessingWithdrawals } from '../journal';

const rpc = supabase.rpc as unknown as jest.Mock;
const session = requireSupabaseSession as jest.Mock;
const captureException = Sentry.captureException as jest.Mock;

/**
 * A stand-in for the PostgREST builder: thenable, and recording everything the fallback is
 * required to ASK FOR — the expected-caller header, the server-side filters and the row
 * bound. Deliberately dumb: it answers with the fixture whatever was asked, so a test that
 * wants the filter honoured has to say so, and a missing filter cannot hide behind it.
 */
function answers(result: { data: unknown; error: unknown; status?: number }) {
  const headers: Record<string, string> = {};
  const filters: [string, unknown][] = [];
  let limit: number | null = null;
  const builder = {
    headers,
    filters,
    get limit_() {
      return limit;
    },
    setHeader(name: string, value: string) {
      headers[name] = value;
      return builder;
    },
    is(column: string, value: unknown) {
      filters.push([column, value]);
      return builder;
    },
    limit(count: number) {
      limit = count;
      return builder;
    },
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return builder;
}

const MISSING = { message: 'no function', code: 'PGRST202' };

/** The new RPC is absent; `current_processing_withdrawals` answers with `rows`. */
function fallingBackTo(rows: unknown) {
  const history = answers({ data: rows, error: null });
  rpc.mockImplementation((name: string) => (name === 'active_processing_withdrawals'
    ? answers({ data: null, error: MISSING })
    : history));
  return history;
}

const activeRow = (scope: string, requestedAt: string) => ({
  scope,
  requested_at: requestedAt,
  requested_by: 'u1',
  effective_at: null,
  reinstated_at: null,
});

beforeEach(() => {
  jest.clearAllMocks();
  session.mockResolvedValue('u1');
});

describe('activeProcessingWithdrawals across an app-ahead-of-migration deploy', () => {
  // The app and the backend deploy independently, so this bundle can reach a device before
  // the migration that creates the RPC. Throwing there fails every caller closed:
  // hasCloudConsentForTake parks every cloud take and the privacy screen cannot render.
  // processing_withdrawals predates this migration (20260920000020), so a withdrawal really
  // can be active on a database without the new RPC. Answering [] there would be fail-OPEN on
  // a privacy gate; the fallback asks the older RPC instead and keeps the live episodes.
  it.each(['PGRST202', '42883'])('falls back to the older RPC when the new one is missing (%s)', async (code) => {
    const history = answers({ data: [activeRow('collection', '2026-09-21T00:00:00.000Z')], error: null });
    rpc.mockImplementation((name: string) => (name === 'active_processing_withdrawals'
      ? answers({ data: null, error: { message: 'no function', code } })
      : history));

    await expect(activeProcessingWithdrawals('u1')).resolves.toEqual([{
      scope: 'collection',
      requestedAt: '2026-09-21T00:00:00.000Z',
      requestedBy: 'u1',
      effectiveAt: null,
      reinstatedAt: null,
    }]);
    expect(rpc).toHaveBeenCalledWith('current_processing_withdrawals');
  });

  it('fails closed when the fallback read fails too', async () => {
    rpc.mockImplementation((name: string) => (name === 'active_processing_withdrawals'
      ? answers({ data: null, error: MISSING })
      : answers({ data: null, error: { message: 'denied', code: '42501' } })));

    await expect(activeProcessingWithdrawals('u1')).rejects.toThrow('denied');
  });

  it('reports the compatibility path rather than passing silently', async () => {
    fallingBackTo([]);

    await activeProcessingWithdrawals('u1');

    expect(captureException).toHaveBeenCalledTimes(1);
    const [reported, context] = captureException.mock.calls[0];
    expect(reported).toBeInstanceOf(Error);
    expect((reported as Error).message).toContain('PGRST202');
    expect(context).toEqual({
      tags: { flow: 'activeProcessingWithdrawals', reason: 'missing_rpc' },
    });
  });

  it('still fails closed on every other error', async () => {
    // A permission denial, an expired JWT or a session_mismatch is not a deployment-order
    // fact: answering "not withdrawn" for one would keep collecting for a withdrawn account.
    for (const code of ['42501', 'PGRST301', '28000']) {
      rpc.mockReturnValue(answers({ data: null, error: { message: 'denied', code } }));
      await expect(activeProcessingWithdrawals('u1')).rejects.toThrow('denied');
    }
    expect(captureException).not.toHaveBeenCalled();
  });

  // goodparts-ao0 / GOODPARTS-ANDROID-J: an empty response body comes back as an error with
  // every field empty; the rejection must still say something, with the HTTP status.
  it('names an all-empty Postgrest error, with the response status', async () => {
    rpc.mockReturnValue(answers({ data: null, error: { message: '' }, status: 502 }));
    await expect(activeProcessingWithdrawals('u1')).rejects.toThrow('empty Postgrest error [status=502]');
    expect(captureException).not.toHaveBeenCalled();
  });

  it('maps active episodes when the RPC is there', async () => {
    const builder = answers({
      data: [{ scope: 'collection', requested_at: '2026-09-22T00:00:00.000Z', requested_by: 'u1', effective_at: null }],
      error: null,
    });
    rpc.mockReturnValue(builder);

    await expect(activeProcessingWithdrawals('u1')).resolves.toEqual([{
      scope: 'collection',
      requestedAt: '2026-09-22T00:00:00.000Z',
      requestedBy: 'u1',
      effectiveAt: null,
      reinstatedAt: null,
    }]);
    expect(rpc).toHaveBeenCalledWith('active_processing_withdrawals', { p_expected_uid: 'u1' });
    expect(builder.headers).toEqual({ [EXPECTED_CALLER_HEADER]: 'u1' });
  });
});

describe('the fallback may not read capped history as a complete answer', () => {
  // Pins finding 1a. `current_processing_withdrawals` returns HISTORY, newest first, and
  // PostgREST truncates every response at max_rows (config.toml: 1000) without saying so.
  // Filtering `reinstated_at` on the CLIENT — what the unfixed fallback did — filters only
  // what survived that cut, and the live episode of an account with a long history is its
  // OLDEST row, so it is precisely the one `order by requested_at desc` drops first. The
  // filter and the bound belong on the server.
  it('asks the server for active episodes only, within a bound it can check', async () => {
    const history = fallingBackTo([]);

    await activeProcessingWithdrawals('u1');

    expect(history.filters).toEqual([['reinstated_at', null]]);
    expect(history.limit_).toBeGreaterThan(0);
  });

  // Pins finding 1b. A reinstated row coming back means the server did not apply the filter,
  // so what arrived is history — capped, and missing whatever fell off the end. The unfixed
  // fallback dropped that row on the client and answered "no active withdrawal", which is
  // fail-OPEN on exactly the read it could not vouch for.
  it('refuses a history answer rather than filtering it down to "not withdrawn"', async () => {
    fallingBackTo([
      activeRow('collection', '2026-09-21T00:00:00.000Z'),
      { ...activeRow('optional_sharing', '2026-09-20T00:00:00.000Z'), reinstated_at: '2026-09-21T00:00:00.000Z' },
    ]);

    await expect(activeProcessingWithdrawals('u1')).rejects.toThrow(/filter/);
  });

  it('refuses an answer that fills the bound, because it may have been truncated', async () => {
    // The partial unique index on (user_id, app, scope) where reinstated_at is null, read
    // through the GoodParts-only current_processing_withdrawals(), caps the answer at two
    // active episodes. Filling the bound means the database is not the shape
    // this code believes in, and a gate must refuse rather than guess which rows are missing.
    fallingBackTo(Array.from({ length: 8 }, (_, i) => activeRow('collection', `2026-09-0${i + 1}T00:00:00.000Z`)));

    await expect(activeProcessingWithdrawals('u1')).rejects.toThrow(/truncated/);
  });

  it('refuses a non-array answer from the older RPC', async () => {
    fallingBackTo({ scope: 'collection' });

    await expect(activeProcessingWithdrawals('u1')).rejects.toThrow('current_processing_withdrawals returned an unexpected response');
  });
});

describe('a row this build cannot read is a failed lookup, not an absent withdrawal', () => {
  // Pins finding 2. What this resolves to decides whether a take's audio is submitted
  // (hasCloudConsentForTake), so a row dropped for being unreadable is not an absence — it is
  // the verdict "no withdrawal", drawn from a response the code just proved it could not
  // parse, and it is the verdict that resumes collecting. The normalizer used to drop
  // silently, so a schema-mismatched answer of [{}] became the empty set and the take went up.
  it.each([
    ['a row that is not an object', ['collection']],
    ['a null row', [null]],
    ['a row with no scope at all', [{}]],
    ['a row whose scope is not a string', [{ scope: 7, requested_at: '2026-09-21T00:00:00.000Z' }]],
    ['a row with no requested_at', [{ scope: 'collection', requested_by: 'u1' }]],
  ])('refuses %s rather than reading it as "no withdrawal"', async (_label, data) => {
    rpc.mockReturnValue(answers({ data, error: null }));

    await expect(activeProcessingWithdrawals('u1'))
      .rejects.toThrow('active_processing_withdrawals returned a row this build cannot read');
  });

  // The compatibility path shares the normalizer, so it inherits the same rule — and says so,
  // because the two paths disagreeing about what counts as an episode is the failure a privacy
  // gate can least afford.
  it('refuses an unreadable row from the fallback read too', async () => {
    fallingBackTo([{}]);

    await expect(activeProcessingWithdrawals('u1'))
      .rejects.toThrow('current_processing_withdrawals returned a row this build cannot read');
  });

  // The deliberate exception, and not a hedge: a row that is legibly some OTHER scope cannot
  // change the answer, because every caller asks about a NAMED scope. Refusing here would be
  // the outage instead of the safeguard — the app ships independently of the backend, so a
  // migration adding a third scope reaches bundles that still read these rows, and throwing
  // would park every cloud take for every account holding one. A row whose scope cannot be
  // READ is the opposite case: it might be the scope being asked about, so it throws above.
  it('drops a scope this build does not know, and keeps the ones it does', async () => {
    rpc.mockReturnValue(answers({
      data: [
        activeRow('collection', '2026-09-21T00:00:00.000Z'),
        activeRow('retention', '2026-09-20T00:00:00.000Z'),
        activeRow('optional_sharing', '2026-09-19T00:00:00.000Z'),
      ],
      error: null,
    }));

    await expect(activeProcessingWithdrawals('u1')).resolves.toEqual([
      { scope: 'collection', requestedAt: '2026-09-21T00:00:00.000Z', requestedBy: 'u1', effectiveAt: null, reinstatedAt: null },
      { scope: 'optional_sharing', requestedAt: '2026-09-19T00:00:00.000Z', requestedBy: 'u1', effectiveAt: null, reinstatedAt: null },
    ]);
  });

  // The fields the gate does not decide on stay lenient, so a row that IS identifiable is
  // never thrown away over display copy: the episode is what matters, the attribution is not.
  it('keeps an identifiable episode whose requested_by and effective_at are not strings', async () => {
    rpc.mockReturnValue(answers({
      data: [{ scope: 'collection', requested_at: '2026-09-21T00:00:00.000Z', requested_by: 42, effective_at: 0 }],
      error: null,
    }));

    await expect(activeProcessingWithdrawals('u1')).resolves.toEqual([
      { scope: 'collection', requestedAt: '2026-09-21T00:00:00.000Z', requestedBy: 'unknown', effectiveAt: null, reinstatedAt: null },
    ]);
  });
});

describe('the fallback may not answer for a different account than the caller asked about', () => {
  // Pins finding 1c. current_processing_withdrawals() takes its account from auth.uid() and
  // never calls assert_expected_caller, so the expected-UID header is NOT enforced on this
  // path — unlike active_processing_withdrawals(uuid). If a sign-in completes around the
  // read, the rows describe the REPLACEMENT account. The unfixed fallback answered with them
  // anyway, so a gate asked about one account could be answered from another's history.
  it('refuses, without reading, when the session is no longer the account asked about', async () => {
    const history = fallingBackTo([]);
    session.mockResolvedValueOnce('u1').mockResolvedValue('u2');

    await expect(activeProcessingWithdrawals('u1')).rejects.toThrow(SESSION_MISMATCH);
    expect(rpc).not.toHaveBeenCalledWith('current_processing_withdrawals');
    expect(history.filters).toEqual([]);
  });

  it('refuses when the session rotated while the read was in flight', async () => {
    fallingBackTo([]);
    // Top-of-function read, then the pre-read assertion, then the post-read one.
    session.mockResolvedValueOnce('u1').mockResolvedValueOnce('u1').mockResolvedValue('u2');

    await expect(activeProcessingWithdrawals('u1')).rejects.toThrow(SESSION_MISMATCH);
  });

  it('still states the expected caller on the fallback request', async () => {
    // A no-op against today's RPC, sent anyway: the day current_processing_withdrawals gains
    // assert_expected_caller, this path must already be enforceable rather than exempt.
    const history = fallingBackTo([]);

    await activeProcessingWithdrawals('u1');

    expect(history.headers).toEqual({ [EXPECTED_CALLER_HEADER]: 'u1' });
  });

  it('reads under the session alone when the caller states no account', async () => {
    // Matches withExpectedCaller: a caller with no uid to state keeps the previous
    // behaviour rather than being refused outright.
    const history = fallingBackTo([activeRow('collection', '2026-09-21T00:00:00.000Z')]);
    session.mockResolvedValue('whoever');

    await expect(activeProcessingWithdrawals(null)).resolves.toHaveLength(1);
    expect(history.headers).toEqual({});
  });
});
