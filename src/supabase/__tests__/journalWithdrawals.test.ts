/**
 * The account-wide withdrawal RPCs of supabase/journalWithdrawals.ts (GOO-743), driven through
 * the recording Supabase fake. activeProcessingWithdrawals' fail-closed rules are pinned in
 * activeProcessingWithdrawals.test.ts; this suite covers the history read, the withdraw and
 * reinstate writes, and the edges of the fallback that suite does not reach.
 */
import * as Sentry from '@sentry/react-native';
import { createFakeSupabase, rpc, type FakeCall } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER, SESSION_MISMATCH } from '../expectedCaller';

const mockFake = createFakeSupabase();
/** The uid requireSupabaseSession resolves to, after the fake's own session check. */
const mockSessionUid = { value: 'u1' as string };

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession().then(() => mockSessionUid.value),
}));

import {
  activeProcessingWithdrawals,
  currentProcessingWithdrawals,
  reinstateAccountProcessing,
  withdrawAccountProcessing,
} from '../journalWithdrawals';

const captureException = Sentry.captureException as jest.Mock;
const MISSING = { message: 'no function', code: 'PGRST202' };

function callerHeader(call: FakeCall): unknown {
  return call.ops.find(([m, args]) => m === 'setHeader' && args[0] === EXPECTED_CALLER_HEADER)?.[1][1];
}

function onlyCall(name: string): FakeCall {
  const matching = mockFake.calls.filter(rpc(name));
  expect(matching).toHaveLength(1);
  return matching[0];
}

const historyRow = (overrides: Record<string, unknown> = {}) => ({
  scope: 'collection',
  requested_at: '2026-09-21T00:00:00.000Z',
  requested_by: 'u1',
  effective_at: '2026-09-22T00:00:00.000Z',
  reinstated_at: null,
  ...overrides,
});

beforeEach(() => {
  mockFake.reset();
  captureException.mockClear();
  mockSessionUid.value = 'u1';
});

describe('currentProcessingWithdrawals', () => {
  it('asks for the history as the stated caller and maps each episode', async () => {
    mockFake.on(rpc('current_processing_withdrawals'), {
      data: [
        historyRow(),
        historyRow({ scope: 'optional_sharing', effective_at: null, reinstated_at: '2026-09-23T00:00:00.000Z' }),
      ],
    });

    await expect(currentProcessingWithdrawals('u1')).resolves.toEqual([
      {
        scope: 'collection',
        requestedAt: '2026-09-21T00:00:00.000Z',
        requestedBy: 'u1',
        effectiveAt: '2026-09-22T00:00:00.000Z',
        reinstatedAt: null,
      },
      {
        scope: 'optional_sharing',
        requestedAt: '2026-09-21T00:00:00.000Z',
        requestedBy: 'u1',
        effectiveAt: null,
        reinstatedAt: '2026-09-23T00:00:00.000Z',
      },
    ]);
    const call = onlyCall('current_processing_withdrawals');
    expect(call.args).toEqual([]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('sends no expected-caller header when the caller states no account', async () => {
    mockFake.on(rpc('current_processing_withdrawals'), { data: [] });

    await expect(currentProcessingWithdrawals()).resolves.toEqual([]);
    expect(onlyCall('current_processing_withdrawals').ops).toEqual([]);
  });

  // The history screen is display, not a gate: a row it cannot show is left out rather than
  // blanking the screen, and the server stays authoritative over what is actually withdrawn.
  it('leaves out rows it cannot display and keeps the ones it can', async () => {
    mockFake.on(rpc('current_processing_withdrawals'), {
      data: [
        null,
        'collection',
        historyRow({ scope: 'retention' }),
        historyRow({ requested_at: 7 }),
        historyRow({ effective_at: 0 }),
        historyRow({ requested_by: 42, reinstated_at: 5 }),
      ],
    });

    await expect(currentProcessingWithdrawals('u1')).resolves.toEqual([{
      scope: 'collection',
      requestedAt: '2026-09-21T00:00:00.000Z',
      requestedBy: 'unknown',
      effectiveAt: '2026-09-22T00:00:00.000Z',
      reinstatedAt: null,
    }]);
  });

  it('throws the server error with its diagnostics', async () => {
    mockFake.on(rpc('current_processing_withdrawals'), { error: { message: 'denied', code: '42501' } });

    await expect(currentProcessingWithdrawals('u1')).rejects.toThrow('denied [code=42501]');
  });

  it('refuses a non-array answer rather than reading it as no history', async () => {
    mockFake.on(rpc('current_processing_withdrawals'), { data: { scope: 'collection' } });

    await expect(currentProcessingWithdrawals('u1'))
      .rejects.toThrow('current_processing_withdrawals returned an unexpected response');
  });

  it('sends nothing without a session', async () => {
    mockFake.failSession(new Error('Not signed in'));

    await expect(currentProcessingWithdrawals('u1')).rejects.toThrow('Not signed in');
    expect(mockFake.calls).toEqual([]);
  });
});

describe('activeProcessingWithdrawals edges', () => {
  it('passes a null expected uid to the RPC when the caller states none', async () => {
    mockFake.on(rpc('active_processing_withdrawals'), { data: [] });

    await expect(activeProcessingWithdrawals()).resolves.toEqual([]);
    const call = onlyCall('active_processing_withdrawals');
    expect(call.args).toEqual([{ p_expected_uid: null }]);
    expect(callerHeader(call)).toBeUndefined();
  });

  it('refuses a non-array answer from the new RPC', async () => {
    mockFake.on(rpc('active_processing_withdrawals'), { data: { scope: 'collection' } });

    await expect(activeProcessingWithdrawals('u1'))
      .rejects.toThrow('active_processing_withdrawals returned an unexpected response');
  });

  it('keeps a string effective_at on an active episode', async () => {
    mockFake.on(rpc('active_processing_withdrawals'), { data: [historyRow()] });

    await expect(activeProcessingWithdrawals('u1')).resolves.toEqual([{
      scope: 'collection',
      requestedAt: '2026-09-21T00:00:00.000Z',
      requestedBy: 'u1',
      effectiveAt: '2026-09-22T00:00:00.000Z',
      reinstatedAt: null,
    }]);
  });

  it('bounds the fallback read far below the PostgREST row cap, and pins the session across it', async () => {
    mockFake.on(rpc('active_processing_withdrawals'), { error: MISSING });
    mockFake.on(rpc('current_processing_withdrawals'), { data: [historyRow({ effective_at: null })] });

    await expect(activeProcessingWithdrawals('u1')).resolves.toHaveLength(1);
    const call = onlyCall('current_processing_withdrawals');
    expect(call.ops).toEqual([
      ['is', ['reinstated_at', null]],
      ['limit', [8]],
      ['setHeader', [EXPECTED_CALLER_HEADER, 'u1']],
    ]);
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  // With no expected uid the pre-read session is the pin: a sign-in that completes during the
  // read changes auth.uid(), so the rows would describe a different account than the one the
  // read started under.
  it('refuses a fallback answer read under a session that changed mid-read, even with no stated caller', async () => {
    mockFake.on(rpc('active_processing_withdrawals'), { error: MISSING });
    mockFake.on(rpc('current_processing_withdrawals'), () => {
      mockSessionUid.value = 'u2';
      return { data: [] };
    });

    await expect(activeProcessingWithdrawals(null)).rejects.toThrow(SESSION_MISMATCH);
  });

  it('refuses an unreadable non-object fallback row rather than treating it as absent', async () => {
    mockFake.on(rpc('active_processing_withdrawals'), { error: MISSING });
    mockFake.on(rpc('current_processing_withdrawals'), { data: [null] });

    await expect(activeProcessingWithdrawals('u1'))
      .rejects.toThrow('current_processing_withdrawals returned a row this build cannot read');
  });
});

describe('withdrawAccountProcessing', () => {
  it('withdraws the named scope as the stated caller and returns the server timestamp', async () => {
    mockFake.on(rpc('withdraw_account_processing'), { data: '2026-09-24T00:00:00.000Z' });

    await expect(withdrawAccountProcessing('optional_sharing', 'u1')).resolves.toBe('2026-09-24T00:00:00.000Z');
    const call = onlyCall('withdraw_account_processing');
    expect(call.args).toEqual([{ p_scope: 'optional_sharing' }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('throws a session mismatch from the server as its own message', async () => {
    mockFake.on(rpc('withdraw_account_processing'), { error: { message: SESSION_MISMATCH, code: '28000' } });

    await expect(withdrawAccountProcessing('collection', 'u1')).rejects.toThrow(`${SESSION_MISMATCH} [code=28000]`);
  });

  // The caller treats a resolved promise as "withdrawn"; an answer that is not the timestamp
  // cannot confirm that, so it must not resolve.
  it('refuses an answer that is not the effective timestamp', async () => {
    mockFake.on(rpc('withdraw_account_processing'), { data: null });

    await expect(withdrawAccountProcessing('collection'))
      .rejects.toThrow('withdraw_account_processing returned an unexpected response');
    expect(onlyCall('withdraw_account_processing').ops).toEqual([]);
  });

  it('sends nothing without a session', async () => {
    mockFake.failSession(new Error('Not signed in'));

    await expect(withdrawAccountProcessing('collection', 'u1')).rejects.toThrow('Not signed in');
    expect(mockFake.calls).toEqual([]);
  });
});

describe('reinstateAccountProcessing', () => {
  it('reinstates the named scope as the stated caller', async () => {
    await expect(reinstateAccountProcessing('collection', 'u1')).resolves.toBeUndefined();
    const call = onlyCall('reinstate_account_processing');
    expect(call.args).toEqual([{ p_scope: 'collection' }]);
    expect(callerHeader(call)).toBe('u1');
  });

  it('throws the server error rather than reporting a reinstatement that did not happen', async () => {
    mockFake.on(rpc('reinstate_account_processing'), { error: { message: 'denied', code: '42501' } });

    await expect(reinstateAccountProcessing('optional_sharing')).rejects.toThrow('denied [code=42501]');
  });
});
