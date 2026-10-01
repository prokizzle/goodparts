import { requireSupabaseSession, supabase } from '../../supabase/config';
import { clearAnalyticsIdentityCache, resolveAnalyticsId } from '../analyticsIdentity';

jest.mock('../../supabase/config', () => ({
  requireSupabaseSession: jest.fn(),
  supabase: { rpc: jest.fn() },
}));

const rpc = supabase.rpc as jest.Mock;
const session = requireSupabaseSession as jest.Mock;
const setHeader = jest.fn();

const UID = 'a1111111-1111-1111-1111-111111111111';
const ANALYTICS_ID = '0B6F1F5E-1D0C-4C55-9E43-6C7F0F1A2B3C';

/** A thenable PostgREST builder that remembers the expected-caller header. */
function answer(result: { data: unknown; error: unknown }) {
  const builder = {
    setHeader: (name: string, value: string) => {
      setHeader(name, value);
      return builder;
    },
    then: (resolve: (r: typeof result) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(result).then(resolve, reject),
  };
  return builder;
}

beforeEach(() => {
  clearAnalyticsIdentityCache();
  rpc.mockReset().mockImplementation(() => answer({ data: ANALYTICS_ID, error: null }));
  session.mockReset().mockResolvedValue(UID);
  setHeader.mockReset();
});

describe('resolveAnalyticsId', () => {
  it('asks the server for the account analytics id, pinned to the uid', async () => {
    await expect(resolveAnalyticsId(UID)).resolves.toBe(ANALYTICS_ID.toLowerCase());
    expect(rpc).toHaveBeenCalledWith('analytics_identity');
    expect(setHeader).toHaveBeenCalledWith('x-goodparts-expected-uid', UID);
  });

  it('caches per uid, so a second sync costs no request', async () => {
    await resolveAnalyticsId(UID);
    await resolveAnalyticsId(UID);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('shares one request between concurrent lookups', async () => {
    const [a, b] = await Promise.all([resolveAnalyticsId(UID), resolveAnalyticsId(UID)]);
    expect(a).toBe(b);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('returns null, uncached, when the server refuses', async () => {
    rpc.mockImplementationOnce(() => answer({ data: null, error: { message: 'session_mismatch' } }));
    await expect(resolveAnalyticsId(UID)).resolves.toBeNull();
    await expect(resolveAnalyticsId(UID)).resolves.toBe(ANALYTICS_ID.toLowerCase());
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('returns null for an answer that is not a uuid', async () => {
    rpc.mockImplementationOnce(() => answer({ data: UID.slice(0, 8), error: null }));
    await expect(resolveAnalyticsId(UID)).resolves.toBeNull();
  });

  it('returns null without a request when the session is another account', async () => {
    session.mockResolvedValueOnce('b2222222-2222-2222-2222-222222222222');
    await expect(resolveAnalyticsId(UID)).resolves.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('returns null when there is no session at all', async () => {
    session.mockRejectedValueOnce(new Error('no session'));
    await expect(resolveAnalyticsId(UID)).resolves.toBeNull();
  });

  it('returns null when the request itself throws', async () => {
    rpc.mockImplementationOnce(() => {
      throw new Error('network');
    });
    await expect(resolveAnalyticsId(UID)).resolves.toBeNull();
  });

  it('forgets every mapping when the cache is cleared', async () => {
    await resolveAnalyticsId(UID);
    clearAnalyticsIdentityCache();
    await resolveAnalyticsId(UID);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('does not let a lookup in flight during a clear put the mapping back', async () => {
    let release: (r: { data: unknown; error: unknown }) => void = () => {};
    const builder = {
      setHeader: () => builder,
      then: (resolve: (r: { data: unknown; error: unknown }) => unknown) =>
        new Promise<{ data: unknown; error: unknown }>((r) => {
          release = r;
        }).then(resolve),
    };
    rpc.mockImplementationOnce(() => builder);

    const inFlight = resolveAnalyticsId(UID);
    await Promise.resolve();
    await Promise.resolve();
    clearAnalyticsIdentityCache();
    release({ data: ANALYTICS_ID, error: null });
    await expect(inFlight).resolves.toBeNull();

    await resolveAnalyticsId(UID);
    expect(rpc).toHaveBeenCalledTimes(2);
  });
});
