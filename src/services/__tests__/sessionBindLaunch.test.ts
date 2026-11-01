/**
 * The launch guard for bind-session (GOO-855 PR2): only an anonymous session with no app claim,
 * at most one attempt per session per launch, a durable marker after a 200 or 409, and nothing
 * while a sign-in is in flight. All dependencies are injected.
 */
import type { Session } from '@supabase/supabase-js';
import { boundMarkerKey, createLaunchBinder, type LaunchBindDeps } from '../sessionBindLaunch';
import { fakeAccessToken } from '../../supabase/__tests__/testJwt';

const SID = '6f1c1d52-6d1e-4c8a-9f0e-1a2b3c4d5e6f';
const OTHER_SID = '0e9d8c7b-6a5f-4e3d-8c1b-a09f8e7d6c5b';

function session(claims: Record<string, unknown>): Session {
  return { access_token: fakeAccessToken({ sub: 'anon-1', ...claims }) } as Session;
}

const ANON = session({ session_id: SID, is_anonymous: true });

function harness(over: Partial<LaunchBindDeps> = {}) {
  const markers = new Set<string>();
  const deps = {
    getSession: jest.fn(async () => ANON as Session | null),
    isSignInActive: jest.fn(() => false),
    readMarker: jest.fn(async (key: string) => markers.has(key)),
    writeMarker: jest.fn(async (key: string) => {
      markers.add(key);
    }),
    bind: jest.fn(async () => 'done' as const),
    breadcrumb: jest.fn(),
    isForeground: jest.fn(() => true),
    // Retries are sessionBindLaunchRetry.test.ts's; here a scheduled one never fires.
    setTimer: jest.fn(() => () => {}),
    onForeground: jest.fn(),
    startOwedRefresh: jest.fn(),
    gaveUp: jest.fn(),
    ...over,
  } as unknown as jest.Mocked<LaunchBindDeps>;
  return { deps, markers, ensure: createLaunchBinder(deps) };
}

describe('boundMarkerKey', () => {
  it('names the session', () => {
    expect(boundMarkerKey(SID)).toBe(`goodparts:bound:${SID}`);
  });
});

describe('createLaunchBinder', () => {
  it('binds an unbound anonymous session and persists the marker on done', async () => {
    const { deps, markers, ensure } = harness();
    await expect(ensure()).resolves.toBe('done');
    expect(deps.bind).toHaveBeenCalledWith(ANON, 0);
    expect(markers.has(boundMarkerKey(SID))).toBe(true);
  });

  it('skips while a sign-in is in flight, before reading the session', async () => {
    const { deps, ensure } = harness({ isSignInActive: jest.fn(() => true) });
    await expect(ensure()).resolves.toBe('sign-in-active');
    expect(deps.getSession).not.toHaveBeenCalled();
    expect(deps.bind).not.toHaveBeenCalled();
  });

  it('skips when a sign-in starts during the reads, and may try again later this launch', async () => {
    const active = jest.fn().mockReturnValueOnce(false).mockReturnValueOnce(true).mockReturnValue(false);
    const { deps, ensure } = harness({ isSignInActive: active });
    await expect(ensure()).resolves.toBe('sign-in-active');
    expect(deps.bind).not.toHaveBeenCalled();
    await expect(ensure()).resolves.toBe('done');
    expect(deps.bind).toHaveBeenCalledTimes(1);
  });

  it('skips with no session', async () => {
    const { deps, ensure } = harness({ getSession: jest.fn(async () => null) });
    await expect(ensure()).resolves.toBe('no-session');
    expect(deps.bind).not.toHaveBeenCalled();
  });

  it.each([
    ['a permanent session', session({ session_id: SID, is_anonymous: false })],
    ['a session already carrying an app claim', session({ session_id: SID, is_anonymous: true, app: 'goodparts' })],
    ['a token with no session_id', session({ is_anonymous: true })],
    ['an undecodable token', { access_token: 'not-a-jwt' } as Session],
  ])('skips %s', async (_label, s) => {
    const { deps, ensure } = harness({ getSession: jest.fn(async () => s) });
    await expect(ensure()).resolves.toBe('not-eligible');
    expect(deps.bind).not.toHaveBeenCalled();
  });

  it('skips a session whose marker is already persisted', async () => {
    const { deps, markers, ensure } = harness();
    markers.add(boundMarkerKey(SID));
    await expect(ensure()).resolves.toBe('marked');
    expect(deps.bind).not.toHaveBeenCalled();
  });

  it('makes at most one attempt per session per launch, even when it was not settled', async () => {
    const { deps, markers, ensure } = harness({ bind: jest.fn(async () => 'absent' as const) });
    await expect(ensure()).resolves.toBe('absent');
    await expect(ensure()).resolves.toBe('attempted');
    await expect(ensure()).resolves.toBe('attempted');
    expect(deps.bind).toHaveBeenCalledTimes(1);
    // 404 (function absent): no marker, so a later launch can try again once.
    expect(markers.size).toBe(0);
  });

  it('concurrent bootstraps on one launch make one attempt and share its result', async () => {
    const { deps, ensure } = harness();
    const results = await Promise.all([ensure(), ensure()]);
    expect(results).toEqual(['done', 'done']);
    expect(deps.bind).toHaveBeenCalledTimes(1);
    await expect(ensure()).resolves.toBe('attempted');
  });

  it('a second caller during an in-flight bind waits for that bind to settle', async () => {
    let finish: (outcome: 'done') => void = () => {};
    const bind = jest.fn(() => new Promise<'done'>((resolve) => (finish = resolve)));
    const { deps, ensure } = harness({ bind });
    const first = ensure();
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    expect(bind).toHaveBeenCalledTimes(1);
    let secondSettled = false;
    const second = ensure().then((result) => {
      secondSettled = true;
      return result;
    });
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    expect(secondSettled).toBe(false);
    finish('done');
    await expect(Promise.all([first, second])).resolves.toEqual(['done', 'done']);
    expect(deps.bind).toHaveBeenCalledTimes(1);
    expect(deps.writeMarker).toHaveBeenCalledTimes(1);
  });

  it('shares an in-flight bind that throws as one error and one breadcrumb', async () => {
    let fail: (error: Error) => void = () => {};
    const bind = jest.fn(() => new Promise<'done'>((_resolve, reject) => (fail = reject)));
    const { deps, ensure } = harness({ bind });
    const first = ensure();
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
    const second = ensure();
    fail(new Error('bind'));
    await expect(Promise.all([first, second])).resolves.toEqual(['error', 'error']);
    expect(deps.breadcrumb).toHaveBeenCalledTimes(1);
    await expect(ensure()).resolves.toBe('attempted');
  });

  it('a new anonymous session on the same launch gets its own attempt', async () => {
    const getSession = jest
      .fn()
      .mockResolvedValueOnce(ANON)
      .mockResolvedValueOnce(session({ session_id: OTHER_SID, is_anonymous: true }));
    const { deps, ensure } = harness({ getSession });
    await ensure();
    await ensure();
    expect(deps.bind).toHaveBeenCalledTimes(2);
  });

  it.each(['absent', 'skipped', 'refused', 'failed'] as const)('writes no marker after %s', async (outcome) => {
    const { deps, ensure } = harness({ bind: jest.fn(async () => outcome) });
    await expect(ensure()).resolves.toBe(outcome);
    expect(deps.writeMarker).not.toHaveBeenCalled();
  });

  it('never throws: a failing dependency is a breadcrumb', async () => {
    const { deps, ensure } = harness({ getSession: jest.fn(async () => Promise.reject(new Error('lock'))) });
    await expect(ensure()).resolves.toBe('error');
    expect(deps.breadcrumb).toHaveBeenCalledWith('launch bind failed');
  });
});
