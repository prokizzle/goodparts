import { act, renderHook } from '@testing-library/react-native';
import * as Sentry from '@sentry/react-native';
import type { AgoCandidate } from '../../components/journal/ago/agoEcho';
import { getAgoDismissal, saveAgoDismissal } from '../../services/agoDismissal';

jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
// The hook's default read; every test passes its own.
jest.mock('../../supabase/journal', () => ({ loadEntriesWrittenIn: jest.fn() }));
// The device store, in memory: what a relaunch would read back.
jest.mock('../../services/agoDismissal', () => {
  let stored: unknown = null;
  return {
    getAgoDismissal: jest.fn(async () => stored),
    saveAgoDismissal: jest.fn(async (d: unknown) => { stored = d; }),
    __reset: () => { stored = null; },
  };
});

import { useAgoEcho, type AgoEchoInput } from '../useAgoEcho';

const NOW = new Date(2026, 9, 16, 9);
const DAY = 100;
const yearAgo: AgoCandidate = {
  id: 'e1', status: 'enriched', createdAt: new Date(2025, 9, 16, 8), title: 'Synthetic title', parts: [{ name: 'the driver' }],
};
const monthAgo: AgoCandidate = { id: 'e2', status: 'enriched', createdAt: new Date(2026, 8, 16, 8), title: 'Another title' };

type Props = Pick<AgoEchoInput, 'accountKey' | 'localDay' | 'revision'>;
const START: Props = { accountKey: 'uid-a:0', localDay: DAY, revision: 1 };

function mount(load: AgoEchoInput['load'], initialProps: Props = START) {
  return renderHook((props: Props) => useAgoEcho({ ...props, load, now: () => NOW }), { initialProps });
}

const flush = () => act(async () => {});

beforeEach(() => {
  jest.clearAllMocks();
  (jest.requireMock('../../services/agoDismissal') as { __reset: () => void }).__reset();
});

describe('useAgoEcho (GOO-766)', () => {
  it('reads the anniversary ranges once and shows the one echo', async () => {
    const load = jest.fn().mockResolvedValue([yearAgo]);
    const hook = await mount(load);
    await flush();
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0][0]).toHaveLength(3);
    expect(hook.result.current.echo).toMatchObject({ entryId: 'e1', span: 'year', onTheDay: true });
  });

  it('shows nothing while the read is in flight, and nothing when no entry has an anniversary', async () => {
    let resolve: (rows: AgoCandidate[]) => void = () => {};
    const load = jest.fn(() => new Promise<AgoCandidate[]>((r) => { resolve = r; }));
    const hook = await mount(load);
    expect(hook.result.current.echo).toBeNull();
    await act(async () => resolve([]));
    expect(hook.result.current.echo).toBeNull();
  });

  it('stays gone for the day once dismissed: one echo per visit, never the next in line', async () => {
    const load = jest.fn().mockResolvedValue([yearAgo, monthAgo]);
    const hook = await mount(load);
    await flush();
    await act(async () => hook.result.current.dismiss());
    expect(hook.result.current.echo).toBeNull();
    // A later journal load reads again, and still shows nothing today.
    await hook.rerender({ ...START, revision: 2 });
    await flush();
    expect(hook.result.current.echo).toBeNull();
  });

  it('saves the dismissal with the day, so a relaunch the same day does not bring it back', async () => {
    const load = jest.fn().mockResolvedValue([yearAgo]);
    const first = await mount(load);
    await flush();
    await act(async () => first.result.current.dismiss());
    expect(saveAgoDismissal).toHaveBeenCalledWith({ day: DAY, entryId: 'e1' });
    await first.unmount();

    const relaunched = await mount(load);
    await flush();
    expect(getAgoDismissal).toHaveBeenCalled();
    expect(relaunched.result.current.echo).toBeNull();
  });

  it('shows again the next day, even after a dismissal saved the day before', async () => {
    const load = jest.fn().mockResolvedValue([yearAgo]);
    const hook = await mount(load);
    await flush();
    await act(async () => hook.result.current.dismiss());
    await hook.rerender({ ...START, localDay: DAY + 1 });
    await flush();
    expect(hook.result.current.echo).not.toBeNull();
  });

  it('reads again for another account', async () => {
    const load = jest.fn().mockResolvedValue([yearAgo]);
    const hook = await mount(load);
    await flush();
    await hook.rerender({ ...START, accountKey: 'uid-b:0' });
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('drops the card when its entry is deleted elsewhere: the next journal load reads again', async () => {
    const load = jest.fn().mockResolvedValueOnce([yearAgo]).mockResolvedValueOnce([]);
    const hook = await mount(load);
    await flush();
    expect(hook.result.current.echo?.entryId).toBe('e1');
    // The delete's reload bumps loadsApplied; the entry is gone from the server read.
    await hook.rerender({ ...START, revision: 2 });
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
    expect(hook.result.current.echo).toBeNull();
  });

  it('shows the part as it is now after a rename elsewhere', async () => {
    const renamed = { ...yearAgo, parts: [{ name: 'the planner' }] };
    const load = jest.fn().mockResolvedValueOnce([yearAgo]).mockResolvedValueOnce([renamed]);
    const hook = await mount(load);
    await flush();
    await hook.rerender({ ...START, revision: 2 });
    await flush();
    expect(hook.result.current.echo?.partName).toBe('The planner');
  });

  it('never shows one account’s echo to the next, even when the first read lands late', async () => {
    let resolveFirst: (rows: AgoCandidate[]) => void = () => {};
    const load = jest.fn()
      .mockImplementationOnce(() => new Promise<AgoCandidate[]>((r) => { resolveFirst = r; }))
      .mockResolvedValueOnce([]);
    const hook = await mount(load);
    await hook.rerender({ ...START, accountKey: 'uid-b:0' });
    await flush();
    await act(async () => resolveFirst([yearAgo]));
    expect(hook.result.current.echo).toBeNull();
  });

  it('reads nothing signed out, and dismissing then saves nothing', async () => {
    const load = jest.fn().mockResolvedValue([yearAgo]);
    const hook = await mount(load, { ...START, accountKey: null });
    await flush();
    await act(async () => hook.result.current.dismiss());
    expect(load).not.toHaveBeenCalled();
    expect(hook.result.current.echo).toBeNull();
    expect(saveAgoDismissal).not.toHaveBeenCalled();
  });

  it('reports a failed read and stays silent on home', async () => {
    const load = jest.fn().mockRejectedValue(new Error('offline'));
    const hook = await mount(load);
    await flush();
    expect(hook.result.current.echo).toBeNull();
    expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { tags: { flow: 'agoEcho' } });
  });
});
