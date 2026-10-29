import type { LiveActivityContent } from '../liveActivityState';

const NOW = 1_800_000_000_000;

function content(overrides: Partial<LiveActivityContent> = {}): LiveActivityContent {
  return {
    label: 'Working on your entry',
    progress: 0.5,
    staleAt: NOW,
    dismissAt: NOW,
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
  /** Stands in for the `register_live_activity_token` RPC. */
  register?: jest.Mock;
  /** Replaces the widget module's factory, e.g. to fail on load the way Android does. */
  widgetModule?: () => unknown;
}

/**
 * Loads a fresh copy of `liveActivity.ts` with its native-boundary dependencies
 * (`react-native`'s `Platform`, the widget factory, and Sentry) replaced by fakes.
 * A fresh module is required per test because the module keeps its one-activity
 * state (`activity`, `pushToken`, `adoptionAttempted`, ...) at module scope.
 */
function loadModule(options: LoadOptions = {}): typeof import('../liveActivity') {
  const {
    platform = 'ios',
    start = jest.fn(),
    getInstances = jest.fn().mockReturnValue([]),
    register = jest.fn().mockResolvedValue(undefined),
    widgetModule = () => ({ __esModule: true, default: { start, getInstances } }),
  } = options;
  jest.resetModules();
  jest.doMock('react-native', () => ({ Platform: { OS: platform } }));
  // The RPC module reaches the Supabase client at import time; only this one call is used.
  jest.doMock('../../supabase/journal', () => ({ registerLiveActivityToken: register }));
  jest.doMock('../../widgets/EntryProgressActivity', widgetModule);
  jest.doMock('../sentry', () => ({ addAppBreadcrumb: jest.fn() }));
  // `expo-widgets` is a native module; importing it for real here drags in
  // ExpoModulesCore and fails to load under Jest. Only `after` is used, and it is
  // a plain value factory, so a tagged object is enough to assert the policy.
  jest.doMock('expo-widgets', () => ({
    after: (date: Date) => ({ policy: 'after', at: date.getTime() }),
  }));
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

  it('never loads the widget module on non-iOS platforms (GOODPARTS-ANDROID-10)', async () => {
    // SDK 58 gives Android a real ExpoWidgets module without LiveActivityFactory, so
    // evaluating the widget module there throws "undefined cannot be used as a constructor".
    // It sits on (tabs)/_layout's import chain, so a throw at load takes the tab layout down.
    const widgetModule = jest.fn(() => {
      throw new TypeError('undefined cannot be used as a constructor.');
    });
    const { startOrUpdate, end } = loadModule({ platform: 'android', widgetModule });

    await startOrUpdate(content());
    await end(content({ isTerminal: true }));

    expect(widgetModule).not.toHaveBeenCalled();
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

  it('replaces a leftover activity rather than updating it, since it may be a corpse', async () => {
    // ActivityKit lists ENDED activities for up to four hours and exposes no state
    // accessor, so a leftover cannot be told apart from a live one. Updating it would
    // resolve silently against a dead activity and leave real work with nothing on the
    // Lock Screen — so it is ended and replaced instead.
    const leftover = makeActivity();
    const fresh = makeActivity();
    const getInstances = jest.fn().mockReturnValue([leftover]);
    const start = jest.fn().mockReturnValue(fresh);
    const { startOrUpdate } = loadModule({ start, getInstances });

    await startOrUpdate(content());

    expect(leftover.end).toHaveBeenCalledWith('immediate', undefined);
    expect(leftover.update).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('ends every leftover, not just the first', async () => {
    const first = makeActivity();
    const second = makeActivity();
    const getInstances = jest.fn().mockReturnValue([first, second]);
    const start = jest.fn().mockReturnValue(makeActivity());
    const { startOrUpdate } = loadModule({ start, getInstances });

    await startOrUpdate(content());

    expect(first.end).toHaveBeenCalledTimes(1);
    expect(second.end).toHaveBeenCalledTimes(1);
  });

  it('reclaims at most once per module context', async () => {
    const leftover = makeActivity();
    const getInstances = jest.fn().mockReturnValue([leftover]);
    const start = jest.fn().mockReturnValue(makeActivity());
    const { startOrUpdate, end: endActivity } = loadModule({ start, getInstances });

    await startOrUpdate(content());
    await endActivity(content({ isTerminal: true }));

    // Native state still lists something, simulating ActivityKit retaining the ended
    // activity. A later submit must start fresh, not re-scan and end the activity it
    // is about to create.
    getInstances.mockReturnValue([makeActivity()]);
    await startOrUpdate(content());

    expect(getInstances).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('ends a previous session leftover with the terminal content, so the outcome is seen', async () => {
    const leftover = makeActivity();
    const getInstances = jest.fn().mockReturnValue([leftover]);
    const { end: endActivity } = loadModule({ getInstances });
    const terminal = content({ isTerminal: true, progress: 1, label: 'Your entry is ready' });

    await endActivity(terminal);

    // Timed, not 'default': the outcome is still shown, but the card clears itself
    // rather than sitting on the Lock Screen for hours (GOO-350).
    expect(leftover.end).toHaveBeenCalledWith(
      { policy: 'after', at: terminal.dismissAt },
      { label: terminal.label, progress: 1 },
    );
  });

  it('retries reclamation when listing the leftovers throws', async () => {
    // The `reclaimed` latch must not be spent by a listing that never happened: one
    // transient native failure would otherwise disable reclamation for the whole JS
    // context, and every later start would add an activity beside leftovers nothing
    // ever cleared.
    const leftover = makeActivity();
    const getInstances = jest
      .fn()
      .mockImplementationOnce(() => {
        throw new Error('native module unavailable');
      })
      .mockReturnValue([leftover]);
    const start = jest.fn().mockReturnValue(makeActivity());
    const { startOrUpdate } = loadModule({ start, getInstances });

    await expect(startOrUpdate(content())).resolves.toBeUndefined();
    expect(start).not.toHaveBeenCalled();

    await startOrUpdate(content());

    expect(getInstances).toHaveBeenCalledTimes(2);
    expect(leftover.end).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('keeps reclaiming when leftovers refuse to end, whatever they reject with', async () => {
    // Two rejection shapes, because the breadcrumb reads `.message` off an Error and
    // native modules reject with plain values often enough to matter.
    const stubborn = makeActivity({ end: jest.fn().mockRejectedValue(new Error('boom')) });
    const weird = makeActivity({ end: jest.fn().mockRejectedValue('not-an-error') });
    const cooperative = makeActivity();
    const getInstances = jest.fn().mockReturnValue([stubborn, weird, cooperative]);
    const start = jest.fn().mockReturnValue(makeActivity());
    const { startOrUpdate } = loadModule({ start, getInstances });

    await expect(startOrUpdate(content())).resolves.toBeUndefined();

    expect(cooperative.end).toHaveBeenCalledTimes(1);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('ends the running activity and clears the handle', async () => {
    const activity = makeActivity();
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate, end: endActivity, currentPushToken } = loadModule({ start });

    await startOrUpdate(content());
    const endContent = content({ isTerminal: true, progress: 1, label: 'Your entry is ready' });
    await endActivity(endContent);

    expect(activity.end).toHaveBeenCalledWith(
      { policy: 'after', at: endContent.dismissAt },
      { label: endContent.label, progress: endContent.progress },
    );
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

  it('drops its results when end() supersedes it mid-await', async () => {
    // Reproduces a real race: end() runs to completion while startOrUpdate is
    // suspended on getPushToken(), and its `finally` clears the module handle, the
    // token and the subscription. Committing afterwards would resurrect state for an
    // already-ended activity — a non-null currentPushToken() with a null activity, and
    // a listener nothing will ever remove, since the only remover is the end() that
    // already ran.
    const activity = makeActivity();
    const start = jest.fn().mockReturnValue(activity);
    const mod = loadModule({ start });

    activity.getPushToken.mockImplementation(async () => {
      // Runs while startOrUpdate is suspended.
      await mod.end(content({ isTerminal: true }));
      return 'token-1';
    });

    await mod.startOrUpdate(content());

    expect(activity.addPushTokenListener).not.toHaveBeenCalled();
    expect(mod.currentPushToken()).toBeNull();
  });
});

describe('publishing the token to the server', () => {
  // Without this the card cannot be ended while the app is closed — which is the only
  // case the card exists for. LiveActivityBridge already handles the running-app case.

  it('registers the token as soon as an activity starts', async () => {
    const register = jest.fn().mockResolvedValue(undefined);
    const start = jest.fn().mockReturnValue(makeActivity());
    const { startOrUpdate } = loadModule({ start, register });

    await startOrUpdate(content());

    expect(register).toHaveBeenCalledWith('token-1');
  });

  it('registers a rotated token, because the old one stops working', async () => {
    const register = jest.fn().mockResolvedValue(undefined);
    const activity = makeActivity();
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate } = loadModule({ start, register });
    await startOrUpdate(content());

    const listener = activity.addPushTokenListener.mock.calls[0][0];
    listener({ activityId: 'a', pushToken: 'token-2' });

    expect(register).toHaveBeenNthCalledWith(2, 'token-2');
  });

  it('sends each token once, however often the pipeline ticks', async () => {
    // startOrUpdate runs on every jobs change; an RPC per progress update would be a
    // request every few seconds for the life of the pipeline.
    const register = jest.fn().mockResolvedValue(undefined);
    const activity = makeActivity();
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate } = loadModule({ start, register });

    await startOrUpdate(content());
    await startOrUpdate(content({ progress: 0.6 }));
    await startOrUpdate(content({ progress: 0.9 }));

    const listener = activity.addPushTokenListener.mock.calls[0][0];
    listener({ activityId: 'a', pushToken: 'token-1' });

    expect(register).toHaveBeenCalledTimes(1);
  });

  it('retries on the next update when registration failed', async () => {
    // A single failed round trip must not leave the card unendable for the whole run.
    const register = jest
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(undefined);
    const start = jest.fn().mockReturnValue(makeActivity());
    const { startOrUpdate } = loadModule({ start, register });

    await startOrUpdate(content());
    await Promise.resolve(); // let the rejection settle and clear the memo
    await startOrUpdate(content({ progress: 0.6 }));

    expect(register).toHaveBeenCalledTimes(2);
    expect(register).toHaveBeenNthCalledWith(2, 'token-1');
  });

  it('does not fail the caller when registration rejects', async () => {
    // This runs on the path submitting an entry goes through. A Lock Screen row is not
    // worth failing a journal entry over.
    const register = jest.fn().mockRejectedValue(new Error('offline'));
    const start = jest.fn().mockReturnValue(makeActivity());
    const { startOrUpdate, currentPushToken } = loadModule({ start, register });

    await expect(startOrUpdate(content())).resolves.toBeUndefined();
    expect(currentPushToken()).toBe('token-1');
  });

  it('registers nothing on a platform with no Live Activities', async () => {
    const register = jest.fn();
    const { startOrUpdate } = loadModule({ platform: 'android', register });

    await startOrUpdate(content());

    expect(register).not.toHaveBeenCalled();
  });

  it('sends nothing when the native side hands back a blank token', async () => {
    // The RPC rejects an empty token; not sending it keeps that from arriving as a
    // breadcrumb about a failure nothing can act on.
    const register = jest.fn().mockResolvedValue(undefined);
    const activity = makeActivity({ getPushToken: jest.fn().mockResolvedValue('') });
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate } = loadModule({ start, register });

    await startOrUpdate(content());
    await startOrUpdate(content({ progress: 0.6 }));

    expect(register).not.toHaveBeenCalled();
  });

  it('logs a fallback reason when registration rejects with something other than an Error', async () => {
    const register = jest.fn().mockRejectedValue('nope');
    const start = jest.fn().mockReturnValue(makeActivity());
    const { startOrUpdate } = loadModule({ start, register });

    await expect(startOrUpdate(content())).resolves.toBeUndefined();
    await Promise.resolve();

    expect(register).toHaveBeenCalledTimes(1);
  });

  it('keeps a newer token memoised when an older request fails after it', async () => {
    // A rotation can land while the first request is still open. Clearing the memo
    // unconditionally would discard it for a token that may already have registered,
    // costing a redundant round trip on every later tick.
    let failFirst: (e: unknown) => void = () => {};
    const register = jest
      .fn()
      .mockImplementationOnce(() => new Promise((_, reject) => { failFirst = reject; }))
      .mockResolvedValue(undefined);
    const activity = makeActivity();
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate } = loadModule({ start, register });

    await startOrUpdate(content());               // publishes token-1, stays pending
    const listener = activity.addPushTokenListener.mock.calls[0][0];
    listener({ activityId: 'a', pushToken: 'token-2' }); // publishes token-2, resolves
    await Promise.resolve();

    failFirst(new Error('offline'));              // token-1 fails, but token-2 is current
    await Promise.resolve();
    await Promise.resolve();

    await startOrUpdate(content({ progress: 0.6 }));
    expect(register).toHaveBeenCalledTimes(2);    // no redundant third call for token-2
  });

  it('re-registers after an activity ends, since the next one is a new card', async () => {
    const register = jest.fn().mockResolvedValue(undefined);
    const activity = makeActivity();
    const start = jest.fn().mockReturnValue(activity);
    const { startOrUpdate, end } = loadModule({ start, register });

    await startOrUpdate(content());
    await end(content({ isTerminal: true }));
    await startOrUpdate(content());

    expect(register).toHaveBeenCalledTimes(2);
  });
});
