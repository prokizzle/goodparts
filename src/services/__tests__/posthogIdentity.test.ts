import { planPostHogIdentityAction, syncPostHogIdentity } from '../posthogIdentity';

describe('planPostHogIdentityAction', () => {
  it('resets when there is no target app user id', () => {
    expect(planPostHogIdentityAction('anon-1', null)).toEqual({ kind: 'reset' });
  });

  it('does nothing when the current distinct id already matches the target', () => {
    expect(planPostHogIdentityAction('user-1', 'user-1')).toEqual({ kind: 'none' });
  });

  it('identifies without an alias when there is no current distinct id yet', () => {
    expect(planPostHogIdentityAction('', 'user-1')).toEqual({
      kind: 'identify',
      distinctId: 'user-1',
      previousDistinctId: null,
    });
  });

  it('does not assume every previous distinct id is an anonymous identity', () => {
    expect(planPostHogIdentityAction('anon-1', 'user-1')).toEqual({
      kind: 'identify',
      distinctId: 'user-1',
      previousDistinctId: null,
    });
  });

  it('retains the previous distinct id only for a proven anonymous claim', () => {
    expect(planPostHogIdentityAction('anon-1', 'user-1', true)).toEqual({
      kind: 'identify',
      distinctId: 'user-1',
      previousDistinctId: 'anon-1',
    });
  });
});

describe('syncPostHogIdentity', () => {
  it('resets before identifying when aliasing is not proven', () => {
    const client = {
      getDistinctId: jest.fn(() => ''),
      alias: jest.fn(),
      identify: jest.fn(),
      reset: jest.fn(),
    };

    expect(syncPostHogIdentity(client, 'user-1')).toEqual({
      kind: 'identify',
      distinctId: 'user-1',
      previousDistinctId: null,
    });
    expect(client.alias).not.toHaveBeenCalled();
    expect(client.reset).toHaveBeenCalledTimes(1);
    expect(client.identify).toHaveBeenCalledWith('user-1');
    expect(client.reset.mock.invocationCallOrder[0]).toBeLessThan(client.identify.mock.invocationCallOrder[0]);
  });

  it('identifies a different account without merging the previous account history', () => {
    const client = {
      getDistinctId: jest.fn(() => 'anon-1'),
      alias: jest.fn(),
      identify: jest.fn(),
      reset: jest.fn(),
    };

    expect(syncPostHogIdentity(client, 'user-1')).toEqual({
      kind: 'identify',
      distinctId: 'user-1',
      previousDistinctId: null,
    });
    expect(client.alias).not.toHaveBeenCalled();
    expect(client.reset).toHaveBeenCalledTimes(1);
    expect(client.identify).toHaveBeenCalledWith('user-1');
    expect(client.reset.mock.invocationCallOrder[0]).toBeLessThan(client.identify.mock.invocationCallOrder[0]);
  });

  it('aliases the prior anonymous identity only when the transition proves a claim', () => {
    const client = {
      getDistinctId: jest.fn(() => 'anon-1'),
      alias: jest.fn(),
      identify: jest.fn(),
      reset: jest.fn(),
    };

    expect(syncPostHogIdentity(client, 'user-1', true)).toEqual({
      kind: 'identify', distinctId: 'user-1', previousDistinctId: 'anon-1',
    });
    expect(client.identify).toHaveBeenCalledWith('user-1');
    expect(client.alias).toHaveBeenCalledWith('user-1');
    expect(client.reset).not.toHaveBeenCalled();
    expect(client.alias.mock.invocationCallOrder[0]).toBeLessThan(client.identify.mock.invocationCallOrder[0]);
  });

  it('resets when asked to clear the analytics identity', () => {
    const client = {
      getDistinctId: jest.fn(() => 'user-1'),
      alias: jest.fn(),
      identify: jest.fn(),
      reset: jest.fn(),
    };

    expect(syncPostHogIdentity(client, null)).toEqual({ kind: 'reset' });
    expect(client.reset).toHaveBeenCalledTimes(1);
    expect(client.alias).not.toHaveBeenCalled();
    expect(client.identify).not.toHaveBeenCalled();
  });

  it('does nothing when the current distinct id already matches the target', () => {
    const client = {
      getDistinctId: jest.fn(() => 'user-1'),
      alias: jest.fn(),
      identify: jest.fn(),
      reset: jest.fn(),
    };

    expect(syncPostHogIdentity(client, 'user-1')).toEqual({ kind: 'none' });
    expect(client.alias).not.toHaveBeenCalled();
    expect(client.identify).not.toHaveBeenCalled();
    expect(client.reset).not.toHaveBeenCalled();
  });
});
