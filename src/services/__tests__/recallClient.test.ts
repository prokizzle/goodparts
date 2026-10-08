import { requireSupabaseSession, supabase } from '../../supabase/config';
import { EXPECTED_CALLER_HEADER } from '../../supabase/expectedCaller';
import { RECALL_CLIENT_TIMEOUT_MS, RecallTimeoutError, askJournal } from '../recallClient';
import { CollectionGrantRequiredError, collectionGrantStatus } from '../collectionGrant';

// GOO-788: the one I/O call in recall. Every failure is a failed fetch; nothing throws.

jest.mock('../../supabase/config', () => ({
  requireSupabaseSession: jest.fn(),
  supabase: { functions: { invoke: jest.fn() } },
}));

jest.mock('../collectionGrant', () => {
  const actual = jest.requireActual('../collectionGrant');
  const collectionGrantStatus = jest.fn();
  // The real refusal, over the mocked status (the real one would read device storage).
  const requireCollectionGrant = async (uid: string | null, options = {}) => {
    const status = await collectionGrantStatus(uid, options);
    if (status !== 'granted') throw new actual.CollectionGrantRequiredError(status);
  };
  return { ...actual, collectionGrantStatus, requireCollectionGrant };
});

const invoke = supabase.functions.invoke as jest.Mock;
const grantStatus = collectionGrantStatus as jest.Mock;
const session = requireSupabaseSession as jest.Mock;

const BODY = { question: 'garden', evidence: [{ id: 'e1', kind: 'entry' as const }] };

beforeEach(() => {
  jest.useRealTimers();
  invoke.mockReset();
  session.mockReset().mockResolvedValue('uid-1');
  grantStatus.mockReset().mockResolvedValue('granted');
});

describe('askJournal without the collection grant (GOO-918)', () => {
  it.each(['missing', 'unknown'] as const)('returns a %s refusal as a failed fetch, without invoking', async (status) => {
    grantStatus.mockResolvedValue(status);
    const fetch = await askJournal(BODY, 'uid-1');
    expect(fetch).toEqual({ ok: false, error: expect.any(CollectionGrantRequiredError) });
    expect(fetch.ok === false && (fetch.error as CollectionGrantRequiredError).status).toBe(status);
    expect(grantStatus).toHaveBeenCalledWith('uid-1', {});
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe('askJournal', () => {
  it('invokes recall-answer with the body, the expected caller and an abort signal', async () => {
    invoke.mockResolvedValue({ data: { text: 'a', citeIds: ['e1'] }, error: null });
    await expect(askJournal(BODY, 'uid-1')).resolves.toEqual({ ok: true, answer: { text: 'a', citeIds: ['e1'] } });
    expect(invoke).toHaveBeenCalledWith('recall-answer', {
      body: BODY,
      headers: { [EXPECTED_CALLER_HEADER]: 'uid-1' },
      signal: expect.any(AbortSignal),
    });
  });

  it('sends no expected-caller header when there is no account to state', async () => {
    invoke.mockResolvedValue({ data: { reason: 'thin' }, error: null });
    await askJournal(BODY, null);
    expect(invoke.mock.calls[0][1].headers).toEqual({});
  });

  it('returns a session error as a failed fetch, without invoking', async () => {
    const error = new Error('no session');
    session.mockRejectedValue(error);
    await expect(askJournal(BODY, 'uid-1')).resolves.toEqual({ ok: false, error });
    expect(invoke).not.toHaveBeenCalled();
  });

  it('returns an invoke error as a failed fetch', async () => {
    const error = { name: 'FunctionsHttpError', context: { status: 404 } };
    invoke.mockResolvedValue({ data: null, error });
    await expect(askJournal(BODY, 'uid-1')).resolves.toEqual({ ok: false, error });
  });

  it('returns a thrown invoke as a failed fetch', async () => {
    const error = new Error('offline');
    invoke.mockRejectedValue(error);
    await expect(askJournal(BODY, 'uid-1')).resolves.toEqual({ ok: false, error });
  });

  it('gives up after its timer, aborting the request', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    invoke.mockImplementation((_name: string, options: { signal: AbortSignal }) => {
      signal = options.signal;
      return new Promise(() => {});
    });
    const pending = askJournal(BODY, 'uid-1');
    await jest.advanceTimersByTimeAsync(RECALL_CLIENT_TIMEOUT_MS);
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toBeInstanceOf(RecallTimeoutError);
    expect(signal?.aborted).toBe(true);
  });

  it('waits longer than the server deadline', () => {
    expect(RECALL_CLIENT_TIMEOUT_MS).toBeGreaterThan(22_000);
  });
});
