import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { updateCuriosityQuestionWidget as nativeUpdate } from '../curiosityWidgetNative';
import {
  getCuriosityWidgetEnabled,
  initializeCuriosityWidget,
  setCuriosityWidgetModuleLoader,
  setCuriosityWidgetSnapshotPublisher,
  setCuriosityWidgetEnabled,
  updateCuriosityWidgetAppLock,
  updateCuriosityWidgetPrompt,
} from '../curiosityWidget';
import { curiosityWidgetSnapshot } from '../curiosityWidgetPolicy';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn() },
}));
jest.mock('../curiosityWidgetNative', () => ({ updateCuriosityQuestionWidget: jest.fn() }));

const OFF = curiosityWidgetSnapshot({ enabled: false, appLockEnabled: false, prompt: null });
const LOCKED = curiosityWidgetSnapshot({ enabled: true, appLockEnabled: true, prompt: null });
const WAITING = curiosityWidgetSnapshot({ enabled: true, appLockEnabled: false, prompt: null });
const question = (text: string) => curiosityWidgetSnapshot({ enabled: true, appLockEnabled: false, prompt: { key: 'daily', text } });

describe('curiosity widget service', () => {
  const originalPlatform = Platform.OS;
  const mockUpdateWidget = jest.fn();

  beforeEach(async () => {
    jest.clearAllMocks();
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    setCuriosityWidgetSnapshotPublisher(mockUpdateWidget);
    setCuriosityWidgetModuleLoader(null);
    await initializeCuriosityWidget({ enabled: true });
    updateCuriosityWidgetPrompt(null);
    mockUpdateWidget.mockClear();
  });

  afterAll(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
    setCuriosityWidgetSnapshotPublisher(null);
    setCuriosityWidgetModuleLoader(null);
  });

  // goodparts-bs5 (PERF-02): the home-prompt provider calls this on most store changes. Only a new
  // question (or none, after one) reaches the native timeline.
  it('publishes the prompt only when its payload changes', async () => {
    await updateCuriosityWidgetAppLock(false);
    mockUpdateWidget.mockClear();
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'What did the Critic want?' });
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'What did the Critic want?' });
    expect(mockUpdateWidget).toHaveBeenCalledTimes(1);
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'What did the Planner want?' });
    updateCuriosityWidgetPrompt({ key: 'part:p1', text: 'What did the Planner want?' });
    updateCuriosityWidgetPrompt(null);
    updateCuriosityWidgetPrompt(null);
    expect(mockUpdateWidget.mock.calls).toEqual([
      [question('What did the Critic want?')],
      [question('What did the Planner want?')],
      [curiosityWidgetSnapshot({ enabled: true, appLockEnabled: false, prompt: { key: 'part:p1', text: 'What did the Planner want?' } })],
      [WAITING],
    ]);
  });

  it('loads opt-in and fails closed when storage cannot be read', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce('true');
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce('true');
    await initializeCuriosityWidget({ enabled: false });
    expect(await getCuriosityWidgetEnabled()).toBe(true);

    (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error('storage'));
    await initializeCuriosityWidget({ enabled: false });
    expect(mockUpdateWidget).toHaveBeenLastCalledWith(OFF);
  });

  // GOO-1118: Nick chose on by default (2026-10-15). Only a preference that was never set takes
  // the default; an explicit off stays off, and an unreadable preference still fails closed.
  it('is on when the preference was never set, and an explicit off stays off', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce(null);
    await initializeCuriosityWidget({ enabled: false });
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'A question' });
    expect(mockUpdateWidget).toHaveBeenLastCalledWith(question('A question'));
    expect(await getCuriosityWidgetEnabled()).toBe(true);

    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce('false');
    await initializeCuriosityWidget({ enabled: false });
    expect(mockUpdateWidget).toHaveBeenLastCalledWith(OFF);
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce('false');
    expect(await getCuriosityWidgetEnabled()).toBe(false);
  });

  it('does not store the default, so a stored value is always a choice the user made', async () => {
    await initializeCuriosityWidget({ enabled: false });
    await getCuriosityWidgetEnabled();
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
  });

  it('keeps the locked placeholder under app lock when the widget is on by default', async () => {
    await initializeCuriosityWidget({ enabled: true });
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'A question' });
    expect(mockUpdateWidget).toHaveBeenLastCalledWith(LOCKED);
  });

  it('shows the waiting state, never the turned-off one, before the first question is ready', async () => {
    await initializeCuriosityWidget({ enabled: false });
    expect(mockUpdateWidget).toHaveBeenLastCalledWith(WAITING);
  });

  it('persists opt-in and republishes the latest prompt', async () => {
    expect(Platform.OS).toBe('ios');
    await updateCuriosityWidgetAppLock(false);
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'What needs your attention?' });
    await setCuriosityWidgetEnabled(true);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('goodparts:curiosity-widget-enabled', 'true');
    expect(mockUpdateWidget).toHaveBeenLastCalledWith(question('What needs your attention?'));
  });

  it('keeps the previous safe state when saving opt-in fails', async () => {
    (AsyncStorage.setItem as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
    await expect(setCuriosityWidgetEnabled(true)).rejects.toThrow('disk full');
    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  it('persists opt-out and restores the native module loader default', async () => {
    await setCuriosityWidgetEnabled(false);
    setCuriosityWidgetModuleLoader(null);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('goodparts:curiosity-widget-enabled', 'false');
    expect(mockUpdateWidget).toHaveBeenLastCalledWith(OFF);
  });

  it('publishes through the default native module loader', async () => {
    setCuriosityWidgetSnapshotPublisher(null);
    setCuriosityWidgetModuleLoader(null);
    await initializeCuriosityWidget({ enabled: false });
    expect(nativeUpdate).toHaveBeenCalledWith(WAITING);
  });

  it('propagates a failed native clear when the test publisher is bypassed', async () => {
    setCuriosityWidgetSnapshotPublisher(null);
    setCuriosityWidgetModuleLoader(() => ({ updateCuriosityQuestionWidget: () => { throw new Error('native clear failed'); } }));
    await expect(setCuriosityWidgetEnabled(false)).rejects.toThrow('native clear failed');
  });

  it('reports a failed privacy clear to the opt-out settings flow', async () => {
    await updateCuriosityWidgetAppLock(false);
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'A question' });
    await setCuriosityWidgetEnabled(true);
    setCuriosityWidgetSnapshotPublisher(() => { throw new Error('widget update failed'); });
    await expect(setCuriosityWidgetEnabled(false)).rejects.toThrow('widget update failed');
    expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('goodparts:curiosity-widget-enabled', 'false');
  });

  it('ignores stale initialization after a newer app-lock change', async () => {
    let resolveRead!: (value: string | null) => void;
    (AsyncStorage.getItem as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => { resolveRead = resolve; }));
    const initializing = initializeCuriosityWidget({ enabled: false });
    await updateCuriosityWidgetAppLock(true);
    resolveRead('true');
    await initializing;
    expect(mockUpdateWidget).toHaveBeenLastCalledWith(LOCKED);
  });

  it('applies stored preferences when a prompt arrives during initialization', async () => {
    let resolveRead!: (value: string | null) => void;
    (AsyncStorage.getItem as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => { resolveRead = resolve; }));
    const initializing = initializeCuriosityWidget({ enabled: false });
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'A question' });
    resolveRead('true');
    await initializing;
    expect(mockUpdateWidget).toHaveBeenLastCalledWith(question('A question'));
  });

  it('drops a native publication that becomes stale while loading the widget module', async () => {
    setCuriosityWidgetSnapshotPublisher(null);
    let reentered = false;
    const latestPublisher = jest.fn();
    setCuriosityWidgetModuleLoader(() => {
      if (!reentered) {
        reentered = true;
        updateCuriosityWidgetPrompt(null);
      }
      return { updateCuriosityQuestionWidget: latestPublisher };
    });
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'Old question' });
    await Promise.resolve();
    expect(latestPublisher).toHaveBeenCalledTimes(1);
    expect(latestPublisher).toHaveBeenCalledWith(LOCKED);
  });

  it('updates prompt and app-lock snapshots', async () => {
    await setCuriosityWidgetEnabled(true);
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'What needs your attention?' });
    await updateCuriosityWidgetAppLock(true);
    expect(mockUpdateWidget).toHaveBeenLastCalledWith(LOCKED);
    await updateCuriosityWidgetAppLock(false);
    expect(mockUpdateWidget).toHaveBeenLastCalledWith(question('What needs your attention?'));
  });

  it('skips native publication on Android', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'A question' });
    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  it('swallows a failed widget snapshot write so the app remains usable', () => {
    setCuriosityWidgetSnapshotPublisher(() => {
      throw new Error('native module unavailable');
    });
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'A question' });
    expect(mockUpdateWidget).not.toHaveBeenCalled();
  });

  it('publishes through the native widget module when no test publisher is installed', async () => {
    setCuriosityWidgetSnapshotPublisher(null);
    const publishNative = jest.fn();
    setCuriosityWidgetModuleLoader(() => ({ updateCuriosityQuestionWidget: publishNative }));
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'A question' });
    await Promise.resolve();
    expect(publishNative).toHaveBeenCalledWith(LOCKED);
  });
});

// PR #1061 (Sentry): module state started at off, so a prompt published on cold launch before the
// preference read settled put the off state on the Home Screen of a widget that is on by default.
describe('curiosity widget service, cold launch', () => {
  type Service = typeof import('../curiosityWidget');
  const freshService = (): Service => {
    let service!: Service;
    jest.isolateModules(() => { service = jest.requireActual('../curiosityWidget') as Service; });
    return service;
  };
  const deferredRead = () => {
    let resolve!: (value: string | null) => void;
    (AsyncStorage.getItem as jest.Mock).mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    return (value: string | null) => resolve(value);
  };

  beforeEach(() => {
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
  });

  it('publishes nothing before the preference is read, then the question', async () => {
    const service = freshService();
    const publish = jest.fn();
    service.setCuriosityWidgetSnapshotPublisher(publish);
    const resolveRead = deferredRead();
    const initializing = service.initializeCuriosityWidget({ enabled: false });
    service.updateCuriosityWidgetPrompt({ key: 'daily', text: 'A question' });
    await Promise.resolve();
    expect(publish).not.toHaveBeenCalled();

    resolveRead(null);
    await initializing;
    expect(publish.mock.calls.map(([snapshot]) => snapshot.state)).toEqual(['question']);
  });

  it('still clears to the locked placeholder at once when app lock turns on before the read', async () => {
    const service = freshService();
    const publish = jest.fn();
    service.setCuriosityWidgetSnapshotPublisher(publish);
    const resolveRead = deferredRead();
    const initializing = service.initializeCuriosityWidget({ enabled: false });
    await service.updateCuriosityWidgetAppLock(true);
    expect(publish).toHaveBeenLastCalledWith(LOCKED);

    resolveRead('true');
    await initializing;
    expect(publish.mock.calls.map(([snapshot]) => snapshot.state)).toEqual(['locked', 'locked']);
  });

  it('takes the read after a newer app-lock change when nothing else set the preference', async () => {
    const service = freshService();
    const publish = jest.fn();
    service.setCuriosityWidgetSnapshotPublisher(publish);
    const resolveRead = deferredRead();
    const initializing = service.initializeCuriosityWidget({ enabled: true });
    await service.updateCuriosityWidgetAppLock(false);
    service.updateCuriosityWidgetPrompt({ key: 'daily', text: 'A question' });
    expect(publish).not.toHaveBeenCalled();

    resolveRead('false');
    await initializing;
    expect(publish).toHaveBeenLastCalledWith(OFF);
  });
});
