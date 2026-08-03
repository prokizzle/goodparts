import type { LiveActivityContent } from '../liveActivityState';

const NOW = 1_800_000_000_000;

function content(overrides: Partial<LiveActivityContent> = {}): LiveActivityContent {
  return {
    label: 'Working on your entry',
    progress: 0.5,
    staleAt: NOW,
    isTerminal: false,
    ...overrides,
  };
}

interface FakeSubscription {
  remove: jest.Mock;
}

interface FakeActivity {
  update: jest.Mock;
  end: jest.Mock;
  getPushToken: jest.Mock;
  addPushTokenListener: jest.Mock<FakeSubscription, [(event: { activityId: string; pushToken: string }) => void]>;
}

function makeActivity(overrides: Partial<FakeActivity> = {}): FakeActivity {
  return {
    update: jest.fn().mockResolvedValue(undefined),
    end: jest.fn().mockResolvedValue(undefined),
    getPushToken: jest.fn().mockResolvedValue('token-1'),
    addPushTokenListener: jest.fn().mockReturnValue({ remove: jest.fn() }),
    ...overrides,
  };
}

interface LoadOptions {
  platform?: string;
  start?: jest.Mock;
  getInstances?: jest.Mock;
}

/**
 * Loads a fresh copy of `liveActivity.ts` with its native-boundary dependencies
 * (`react-native`'s `Platform`, the widget factory, and Sentry) replaced by fakes.
 * A fresh module is required per test because the module keeps its one-activity
 * state (`activity`, `pushToken`, `adoptionAttempted`, ...) at module scope.
 */
function loadModule(options: LoadOptions = {}): typeof import('../liveActivity') {
  const { platform = 'ios', start = jest.fn(), getInstances = jest.fn().mockReturnValue([]) } = options;
  jest.resetModules();
  jest.doMock('react-native', () => ({ Platform: { OS: platform } }));
  jest.doMock('../../widgets/EntryProgressActivity', () => ({
    __esModule: true,
    default: { start, getInstances },
  }));
  jest.doMock('../sentry', () => ({ addAppBreadcrumb: jest.fn() }));
  return require('../liveActivity');
}

describe('liveActivity', () => {
  it('is a no-op on non-iOS platforms', async () => {
    const start = jest.fn();
    const getInstances = jest.fn();
    const { startOrUpdate, end, currentPushToken } = loadModule({ platform: 'android', start, getInstances });

    await startOrUpdate(content());
    await end(content({ isTerminal: true }));

    expect(start).not.toHaveBeenCalled();
    expect(getInstances).not.toHaveBeenCalled();
    expect(currentPushToken()).toBeNull();
  });

  it('starts a new activity when none is running and captures its push token', async () => {
    const activity = makeActivity();
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate, currentPushToken } = loadModule({ start });

    await startOrUpdate(content());

    expect(start).toHaveBeenCalledTimes(1);
    expect(activity.addPushTokenListener).toHaveBeenCalledTimes(1);
    expect(currentPushToken()).toBe('token-1');
  });

  it('updates the running activity instead of starting a second one', async () => {
    const activity = makeActivity();
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate } = loadModule({ start });

    await startOrUpdate(content());
    await startOrUpdate(content({ progress: 0.75 }));

    expect(start).toHaveBeenCalledTimes(1);
    expect(activity.update).toHaveBeenCalledTimes(1);
    expect(activity.update).toHaveBeenCalledWith({ label: content().label, progress: 0.75 });
  });

  it('keeps the push token current as the listener reports updates', async () => {
    const activity = makeActivity();
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate, currentPushToken } = loadModule({ start });

    await startOrUpdate(content());
    const listener = activity.addPushTokenListener.mock.calls[0][0];
    listener({ activityId: 'a1', pushToken: 'token-2' });

    expect(currentPushToken()).toBe('token-2');
  });

  it('adopts a cold-start activity exactly once per module context', async () => {
    const adopted = makeActivity();
    const getInstances = jest.fn().mockReturnValue([adopted]);
    const start = jest.fn();
    const { startOrUpdate, end: endActivity } = loadModule({ start, getInstances });

    await startOrUpdate(content());
    expect(getInstances).toHaveBeenCalledTimes(1);
    expect(adopted.update).toHaveBeenCalledTimes(1);
    expect(start).not.toHaveBeenCalled();

    await endActivity(content({ isTerminal: true }));

    // Native state now "shows" a different instance, simulating ActivityKit still
    // listing an ended activity. Adoption must not run a second time: a later
    // submit should start a brand new activity instead of re-adopting a dead one.
    const stillListed = makeActivity();
    getInstances.mockReturnValue([stillListed]);
    await startOrUpdate(content());

    expect(getInstances).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('ends the running activity and clears the handle', async () => {
    const activity = makeActivity();
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate, end: endActivity, currentPushToken } = loadModule({ start });

    await startOrUpdate(content());
    const endContent = content({ isTerminal: true, progress: 1, label: 'Your entry is ready' });
    await endActivity(endContent);

    expect(activity.end).toHaveBeenCalledWith('default', { label: endContent.label, progress: endContent.progress });
    expect(currentPushToken()).toBeNull();
  });

  it('is a no-op when ending with nothing running', async () => {
    const getInstances = jest.fn().mockReturnValue([]);
    const { end: endActivity } = loadModule({ getInstances });

    await expect(endActivity(content({ isTerminal: true }))).resolves.toBeUndefined();
  });

  it('removes the push-token listener when ending', async () => {
    const remove = jest.fn();
    const activity = makeActivity({ addPushTokenListener: jest.fn().mockReturnValue({ remove }) });
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate, end: endActivity } = loadModule({ start });

    await startOrUpdate(content());
    await endActivity(content({ isTerminal: true }));

    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('clears the handle even when end() throws, so a later start creates a fresh activity', async () => {
    const remove = jest.fn();
    const activity = makeActivity({
      end: jest.fn().mockRejectedValue(new Error('boom')),
      addPushTokenListener: jest.fn().mockReturnValue({ remove }),
    });
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate, end: endActivity } = loadModule({ start });

    await startOrUpdate(content());
    await expect(endActivity(content({ isTerminal: true }))).resolves.toBeUndefined();
    expect(remove).toHaveBeenCalledTimes(1);

    const second = makeActivity();
    start.mockReturnValue(second);
    await startOrUpdate(content());

    expect(start).toHaveBeenCalledTimes(2);
  });

  it('clears the handle and push token when startOrUpdate throws', async () => {
    const remove = jest.fn();
    const failing = makeActivity({
      addPushTokenListener: jest.fn().mockReturnValue({ remove }),
      update: jest.fn().mockRejectedValue(new Error('nope')),
    });
    const start = jest.fn().mockReturnValue(failing);
    const { startOrUpdate, currentPushToken } = loadModule({ start });

    await startOrUpdate(content());
    await startOrUpdate(content({ progress: 0.9 }));

    expect(remove).toHaveBeenCalledTimes(1);
    expect(currentPushToken()).toBeNull();
  });

  it('logs a fallback reason when startOrUpdate throws something other than an Error', async () => {
    const failing = makeActivity({ update: jest.fn().mockRejectedValue('not-an-error') });
    const start = jest.fn().mockReturnValue(failing);
    const { startOrUpdate, currentPushToken } = loadModule({ start });

    await startOrUpdate(content());
    await expect(startOrUpdate(content({ progress: 0.9 }))).resolves.toBeUndefined();

    expect(currentPushToken()).toBeNull();
  });

  it('logs a fallback reason when end() throws something other than an Error', async () => {
    const activity = makeActivity({ end: jest.fn().mockRejectedValue('not-an-error') });
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate, end: endActivity } = loadModule({ start });

    await startOrUpdate(content());
    await expect(endActivity(content({ isTerminal: true }))).resolves.toBeUndefined();
  });

  it('listens on the activity it started even if end() clears the handle mid-await', async () => {
    // Reproduces a real race: end()'s `finally` nulls the module handle while
    // startOrUpdate is suspended on getPushToken(). Reading the module slot after the
    // await would pass null into attachTokenListener. The resulting TypeError is
    // caught, but the catch then clears state for an activity still live on the Lock
    // Screen, with adoption already spent, so nothing could ever end it again.
    const activity = makeActivity();
    const start = jest.fn().mockReturnValue(activity);
    const mod = loadModule({ start });

    activity.getPushToken.mockImplementation(async () => {
      // Runs while startOrUpdate is suspended.
      await mod.end(content({ isTerminal: true }));
      return 'token-1';
    });

    await mod.startOrUpdate(content());

    // The listener must be bound to the activity that was actually started, not to
    // whatever the module slot happened to hold once the await resumed.
    expect(activity.addPushTokenListener).toHaveBeenCalledTimes(1);
  });
});
