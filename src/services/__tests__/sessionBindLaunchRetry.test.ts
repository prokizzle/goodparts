/**
 * The launch bind's retry (goodparts-a7x): a bind that failed on the network is tried again with
 * backoff while the app is in the foreground, for the same session only, never beside another
 * attempt, and gives up with one report after the last delay. All dependencies are injected.
 */
import type { Session } from '@supabase/supabase-js';
import {
  LAUNCH_BIND_RETRY_DELAYS_MS,
  boundMarkerKey,
  createLaunchBinder,
  type LaunchBindDeps,
} from '../sessionBindLaunch';
import type { BindOutcome } from '../../supabase/sessionBind';
import { fakeAccessToken } from '../../supabase/__tests__/testJwt';

const SID = '6f1c1d52-6d1e-4c8a-9f0e-1a2b3c4d5e6f';
const OTHER_SID = '0e9d8c7b-6a5f-4e3d-8c1b-a09f8e7d6c5b';

function session(sessionId: string): Session {
  return { access_token: fakeAccessToken({ sub: 'anon-1', session_id: sessionId, is_anonymous: true }) } as Session;
}

const ANON = session(SID);
const OTHER = session(OTHER_SID);

interface Timer {
  run: () => void;
  ms: number;
  cancelled: boolean;
}

function harness(over: Partial<LaunchBindDeps> = {}) {
  const markers = new Set<string>();
  const timers: Timer[] = [];
  const foreground: Array<() => void> = [];
  let live: Session | null = ANON;
  let active = true;
  const deps = {
    getSession: jest.fn(async () => live),
    isSignInActive: jest.fn(() => false),
    readMarker: jest.fn(async (key: string) => markers.has(key)),
    writeMarker: jest.fn(async (key: string) => {
      markers.add(key);
    }),
    bind: jest.fn(async (): Promise<BindOutcome> => 'failed'),
    breadcrumb: jest.fn(),
    isForeground: jest.fn(() => active),
    setTimer: jest.fn((run: () => void, ms: number) => {
      const timer: Timer = { run, ms, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    }),
    onForeground: jest.fn((listener: () => void) => {
      foreground.push(listener);
    }),
    startOwedRefresh: jest.fn(),
    gaveUp: jest.fn(),
    ...over,
  } as unknown as jest.Mocked<LaunchBindDeps>;
  return {
    deps,
    markers,
    timers,
    ensure: createLaunchBinder(deps),
    setSession: (next: Session | null) => {
      live = next;
    },
    setActive: (next: boolean) => {
      active = next;
    },
    /** Comes to the foreground, as AppState 'active' would. */
    resume: () => {
      for (const listener of foreground) listener();
    },
  };
}

/** Lets the retry's chain of awaits settle. */
async function flush(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

function pending(timers: Timer[]): Timer[] {
  return timers.filter((timer) => !timer.cancelled);
}

/** Fires the newest live timer. */
async function fire(timers: Timer[]): Promise<void> {
  const timer = pending(timers).at(-1);
  if (!timer) throw new Error('no timer scheduled');
  timer.cancelled = true;
  timer.run();
  await flush();
}

describe('launch bind retry', () => {
  it('backs off 30 s, 2 min, 10 min, then every 30 min, six retries in all', () => {
    expect(LAUNCH_BIND_RETRY_DELAYS_MS).toEqual([30_000, 120_000, 600_000, 1_800_000, 1_800_000, 1_800_000]);
  });

  it('tries a failed bind again after the first delay, as a retry', async () => {
    const { deps, timers, ensure } = harness();
    await expect(ensure()).resolves.toBe('failed');
    expect(deps.bind).toHaveBeenCalledWith(ANON, 0);
    expect(pending(timers).map((timer) => timer.ms)).toEqual([30_000]);
    await fire(timers);
    expect(deps.bind).toHaveBeenCalledTimes(2);
    expect(deps.bind).toHaveBeenLastCalledWith(ANON, 1);
    expect(deps.breadcrumb).toHaveBeenCalledWith('launch bind retry', { attempt: 1, after: 'failed' });
  });

  it('tries again after a bind that threw', async () => {
    const bind = jest.fn().mockRejectedValueOnce(new Error('bind')).mockResolvedValue('done');
    const { deps, markers, timers, ensure } = harness({ bind });
    await expect(ensure()).resolves.toBe('error');
    await fire(timers);
    expect(deps.breadcrumb).toHaveBeenCalledWith('launch bind retry', { attempt: 1, after: 'error' });
    expect(markers.has(boundMarkerKey(SID))).toBe(true);
    expect(pending(timers)).toHaveLength(0);
  });

  it.each(['done', 'absent', 'skipped', 'refused'] as const)('does not retry after %s', async (outcome) => {
    const { timers, ensure } = harness({ bind: jest.fn(async () => outcome) });
    await ensure();
    expect(timers).toHaveLength(0);
  });

  it('follows the backoff, then gives up with one report and no further timer', async () => {
    const { deps, timers, ensure } = harness();
    await ensure();
    for (const ms of LAUNCH_BIND_RETRY_DELAYS_MS) {
      expect(pending(timers).at(-1)?.ms).toBe(ms);
      await fire(timers);
    }
    expect(deps.bind).toHaveBeenCalledTimes(LAUNCH_BIND_RETRY_DELAYS_MS.length + 1);
    expect(pending(timers)).toHaveLength(0);
    expect(deps.gaveUp).toHaveBeenCalledTimes(1);
    expect(deps.gaveUp).toHaveBeenCalledWith({ attempts: LAUNCH_BIND_RETRY_DELAYS_MS.length + 1, after: 'failed' });
  });

  it('stops retrying once a retry binds, and stores the marker', async () => {
    const bind = jest.fn().mockResolvedValueOnce('failed').mockResolvedValueOnce('failed').mockResolvedValue('done');
    const { deps, markers, timers, ensure } = harness({ bind });
    await ensure();
    await fire(timers);
    await fire(timers);
    expect(markers.has(boundMarkerKey(SID))).toBe(true);
    expect(pending(timers)).toHaveLength(0);
    expect(deps.gaveUp).not.toHaveBeenCalled();
  });

  it('never binds in the background: a timer that comes due there waits for the foreground', async () => {
    const { deps, timers, ensure, setActive, resume } = harness();
    await ensure();
    setActive(false);
    await fire(timers);
    expect(deps.bind).toHaveBeenCalledTimes(1);
    setActive(true);
    resume();
    await flush();
    expect(deps.bind).toHaveBeenCalledTimes(2);
    expect(deps.bind).toHaveBeenLastCalledWith(ANON, 1);
  });

  it('coming to the foreground before the delay has run does not bind early', async () => {
    const { deps, ensure, resume } = harness();
    await ensure();
    resume();
    await flush();
    expect(deps.bind).toHaveBeenCalledTimes(1);
  });

  it('subscribes to the foreground once, however many retries it schedules', async () => {
    const { deps, timers, ensure } = harness();
    await ensure();
    await fire(timers);
    await fire(timers);
    expect(deps.onForeground).toHaveBeenCalledTimes(1);
  });

  it('a new session cancels the old session’s retry and starts its own attempt', async () => {
    const { deps, timers, ensure, setSession } = harness();
    await ensure();
    const old = pending(timers)[0];
    setSession(OTHER);
    await ensure();
    expect(old.cancelled).toBe(true);
    expect(deps.bind).toHaveBeenLastCalledWith(OTHER, 0);
    // The new session failed too, so it has its own first delay.
    expect(pending(timers).map((timer) => timer.ms)).toEqual([30_000]);
  });

  it.each([
    ['no session', null],
    ['a permanent session', { access_token: fakeAccessToken({ sub: 'u', session_id: SID, is_anonymous: false }) } as Session],
  ])('a bootstrap that finds %s cancels the retry', async (_label, next) => {
    const { timers, ensure, setSession } = harness();
    await ensure();
    setSession(next);
    await ensure();
    expect(pending(timers)).toHaveLength(0);
  });

  it('a bootstrap on the same session keeps the retry and makes no attempt of its own', async () => {
    const { deps, timers, ensure } = harness();
    await ensure();
    await expect(ensure()).resolves.toBe('attempted');
    expect(deps.bind).toHaveBeenCalledTimes(1);
    expect(pending(timers)).toHaveLength(1);
  });

  it('a retry that finds another session drops itself without binding', async () => {
    const { deps, timers, ensure, setSession } = harness();
    await ensure();
    setSession(OTHER);
    await fire(timers);
    expect(deps.bind).toHaveBeenCalledTimes(1);
    expect(pending(timers)).toHaveLength(0);
  });

  it('a retry that finds the session already marked stops', async () => {
    const { deps, markers, timers, ensure } = harness();
    await ensure();
    markers.add(boundMarkerKey(SID));
    await fire(timers);
    expect(deps.bind).toHaveBeenCalledTimes(1);
    expect(pending(timers)).toHaveLength(0);
  });

  it('a retry during a sign-in waits the same delay again, without binding', async () => {
    const { deps, timers, ensure } = harness();
    await ensure();
    deps.isSignInActive.mockReturnValue(true);
    await fire(timers);
    expect(deps.bind).toHaveBeenCalledTimes(1);
    expect(pending(timers).map((timer) => timer.ms)).toEqual([30_000]);
    deps.isSignInActive.mockReturnValue(false);
    await fire(timers);
    expect(deps.bind).toHaveBeenLastCalledWith(ANON, 1);
  });

  it('never stacks: a bootstrap during a retry’s bind shares it', async () => {
    let finish: (outcome: BindOutcome) => void = () => {};
    const bind = jest
      .fn()
      .mockResolvedValueOnce('failed')
      .mockImplementationOnce(() => new Promise<BindOutcome>((resolve) => (finish = resolve)));
    const { deps, timers, ensure } = harness({ bind });
    await ensure();
    await fire(timers);
    const joined = ensure();
    await flush();
    finish('done');
    await expect(joined).resolves.toBe('done');
    expect(deps.bind).toHaveBeenCalledTimes(2);
  });

  it('a cancelled timer that fires anyway binds nothing', async () => {
    const { deps, timers, ensure, setSession } = harness();
    await ensure();
    const old = timers[0];
    setSession(OTHER);
    await ensure();
    expect(old.cancelled).toBe(true);
    old.run();
    await flush();
    expect(deps.bind).toHaveBeenCalledTimes(2);
    expect(deps.bind).not.toHaveBeenCalledWith(ANON, 1);
  });

  it('a bootstrap attempt on the session replaces its waiting retry', async () => {
    const bind = jest.fn().mockResolvedValueOnce('failed').mockResolvedValue('done');
    const { deps, timers, ensure } = harness({ bind });
    await ensure();
    // A sign-in that held the retry back gives the session back to the bootstrap (rule 3).
    deps.isSignInActive.mockReturnValueOnce(true);
    await fire(timers);
    expect(pending(timers)).toHaveLength(1);
    await expect(ensure()).resolves.toBe('done');
    expect(pending(timers)).toHaveLength(0);
    expect(deps.bind).toHaveBeenCalledTimes(2);
    expect(deps.bind).toHaveBeenLastCalledWith(ANON, 0);
  });

  it('a retry and a bootstrap that start together share one bind', async () => {
    let release: (s: Session) => void = () => {};
    const { deps, timers, ensure } = harness();
    await ensure();
    deps.isSignInActive.mockReturnValueOnce(true);
    await fire(timers);
    // The retry reads the session; a bootstrap starts its own attempt before that read returns.
    deps.getSession.mockImplementationOnce(() => new Promise<Session>((resolve) => (release = resolve)));
    await fire(timers);
    let finish: (outcome: BindOutcome) => void = () => {};
    deps.bind.mockImplementationOnce(() => new Promise<BindOutcome>((resolve) => (finish = resolve)));
    const bootstrap = ensure();
    await flush();
    release(ANON);
    await flush();
    finish('done');
    await expect(bootstrap).resolves.toBe('done');
    await flush();
    expect(deps.bind).toHaveBeenCalledTimes(2);
    expect(deps.bind).toHaveBeenLastCalledWith(ANON, 0);
  });

  it('a retry whose read outlasts a replacement attempt stands down, even after that attempt settles', async () => {
    let release: (s: Session) => void = () => {};
    const bind = jest.fn().mockResolvedValueOnce('failed').mockResolvedValueOnce('refused');
    const { deps, timers, ensure } = harness({ bind });
    await ensure();
    deps.isSignInActive.mockReturnValueOnce(true);
    await fire(timers);
    deps.getSession.mockImplementationOnce(() => new Promise<Session>((resolve) => (release = resolve)));
    await fire(timers);
    // The bootstrap's attempt settles, terminally, before the retry's read returns.
    await expect(ensure()).resolves.toBe('refused');
    release(ANON);
    await flush();
    expect(deps.bind).toHaveBeenCalledTimes(2);
    expect(pending(timers)).toHaveLength(0);
  });

  it('rechecks the foreground before binding: backgrounded during the marker read, it waits, due', async () => {
    let read: (marked: boolean) => void = () => {};
    const { deps, timers, ensure, setActive, resume } = harness();
    await ensure();
    deps.readMarker.mockImplementationOnce(() => new Promise<boolean>((resolve) => (read = resolve)));
    await fire(timers);
    setActive(false);
    read(false);
    await flush();
    expect(deps.bind).toHaveBeenCalledTimes(1);
    // Its delay has already run: no new timer, it binds on the next 'active'.
    expect(pending(timers)).toHaveLength(0);
    setActive(true);
    resume();
    await flush();
    expect(deps.bind).toHaveBeenCalledTimes(2);
    expect(deps.bind).toHaveBeenLastCalledWith(ANON, 1);
    expect(deps.breadcrumb).toHaveBeenCalledWith('launch bind retry', { attempt: 1, after: 'failed' });
  });

  it('a new session cancels a retry waiting, due, in the background', async () => {
    let read: (marked: boolean) => void = () => {};
    const { deps, timers, ensure, setActive, setSession, resume } = harness();
    await ensure();
    deps.readMarker.mockImplementationOnce(() => new Promise<boolean>((resolve) => (read = resolve)));
    await fire(timers);
    setActive(false);
    read(false);
    await flush();
    setActive(true);
    setSession(OTHER);
    await ensure();
    resume();
    await flush();
    expect(deps.bind).not.toHaveBeenCalledWith(ANON, 1);
    expect(deps.bind).toHaveBeenLastCalledWith(OTHER, 0);
  });

  it('an attempt that settles after another session took over leaves that session’s retry alone', async () => {
    let failA: (outcome: BindOutcome) => void = () => {};
    const bind = jest
      .fn()
      .mockImplementationOnce(() => new Promise<BindOutcome>((resolve) => (failA = resolve)))
      .mockResolvedValue('failed');
    const { deps, timers, ensure, setSession } = harness({ bind });
    const a = ensure();
    await flush();
    setSession(OTHER);
    await expect(ensure()).resolves.toBe('failed');
    const retryB = pending(timers);
    expect(retryB).toHaveLength(1);
    failA('failed');
    await expect(a).resolves.toBe('failed');
    expect(pending(timers)).toEqual(retryB);
    await fire(timers);
    expect(deps.bind).toHaveBeenLastCalledWith(OTHER, 1);
  });

  it('a retry that binds starts the refresh it owes; the launch attempt leaves it to the bootstrap', async () => {
    const bind = jest.fn().mockResolvedValueOnce('done');
    const { deps, ensure } = harness({ bind });
    await ensure();
    expect(deps.startOwedRefresh).not.toHaveBeenCalled();
    const retried = harness({ bind: jest.fn().mockResolvedValueOnce('failed').mockResolvedValue('done') });
    await retried.ensure();
    await fire(retried.timers);
    expect(retried.deps.startOwedRefresh).toHaveBeenCalledTimes(1);
  });

  it('a retry that a bootstrap joined leaves the refresh to that bootstrap', async () => {
    let finish: (outcome: BindOutcome) => void = () => {};
    const bind = jest
      .fn()
      .mockResolvedValueOnce('failed')
      .mockImplementationOnce(() => new Promise<BindOutcome>((resolve) => (finish = resolve)));
    const { deps, timers, ensure } = harness({ bind });
    await ensure();
    await fire(timers);
    const joined = ensure();
    await flush();
    finish('done');
    await expect(joined).resolves.toBe('done');
    expect(deps.startOwedRefresh).not.toHaveBeenCalled();
  });

  it('coming to the foreground with no retry waiting does nothing', async () => {
    const bind = jest.fn().mockResolvedValueOnce('failed').mockResolvedValue('done');
    const { deps, timers, ensure, resume } = harness({ bind });
    await ensure();
    await fire(timers);
    resume();
    await flush();
    expect(deps.bind).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['throws', (deps: jest.Mocked<LaunchBindDeps>) => deps.getSession.mockRejectedValueOnce(new Error('lock'))],
    // auth-js answers an expired token whose refresh failed on the network with no session.
    ['finds no session', (deps: jest.Mocked<LaunchBindDeps>) => deps.getSession.mockResolvedValueOnce(null)],
  ])('a retry whose session read %s counts as a failed try and moves to the next delay', async (_label, arrange) => {
    const { deps, timers, ensure } = harness();
    await ensure();
    arrange(deps);
    await fire(timers);
    expect(deps.breadcrumb).toHaveBeenCalledWith('launch bind retry: no session', { attempt: 1 });
    expect(deps.bind).toHaveBeenCalledTimes(1);
    expect(pending(timers).map((timer) => timer.ms)).toEqual([120_000]);
    await fire(timers);
    expect(deps.bind).toHaveBeenLastCalledWith(ANON, 2);
  });

  it('session reads that keep failing still end in the give-up report', async () => {
    const { deps, timers, ensure, setSession } = harness();
    await ensure();
    setSession(null);
    for (const _ms of LAUNCH_BIND_RETRY_DELAYS_MS) await fire(timers);
    expect(deps.bind).toHaveBeenCalledTimes(1);
    expect(pending(timers)).toHaveLength(0);
    expect(deps.gaveUp).toHaveBeenCalledWith({ attempts: LAUNCH_BIND_RETRY_DELAYS_MS.length + 1, after: 'error' });
  });
});
