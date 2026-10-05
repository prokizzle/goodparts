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

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn() },
}));
jest.mock('../curiosityWidgetNative', () => ({ updateCuriosityQuestionWidget: jest.fn() }));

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

  it('loads opt-in and fails closed when storage cannot be read', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce('true');
    (AsyncStorage.getItem as jest.Mock).mockResolvedValueOnce('true');
    await initializeCuriosityWidget({ enabled: false });
    expect(await getCuriosityWidgetEnabled()).toBe(true);

    (AsyncStorage.getItem as jest.Mock).mockRejectedValueOnce(new Error('storage'));
    await initializeCuriosityWidget({ enabled: false });
    expect(mockUpdateWidget).toHaveBeenLastCalledWith({
      kind: 'placeholder',
      message: 'Open GoodParts to see your question.',
      targetUrl: null,
    });
  });

  it('persists opt-in and republishes the latest prompt', async () => {
    expect(Platform.OS).toBe('ios');
    await updateCuriosityWidgetAppLock(false);
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'What needs your attention?' });
    await setCuriosityWidgetEnabled(true);
    expect(AsyncStorage.setItem).toHaveBeenCalledWith('goodparts:curiosity-widget-enabled', 'true');
    expect(mockUpdateWidget).toHaveBeenLastCalledWith({
      kind: 'prompt',
      message: 'What needs your attention?',
      targetUrl: 'goodparts:///prompt/daily?record=1',
    });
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
    expect(mockUpdateWidget).toHaveBeenLastCalledWith({
      kind: 'placeholder',
      message: 'Open GoodParts to see your question.',
      targetUrl: null,
    });
  });

  it('publishes through the default native module loader', async () => {
    setCuriosityWidgetSnapshotPublisher(null);
    setCuriosityWidgetModuleLoader(null);
    await initializeCuriosityWidget({ enabled: false });
    expect(nativeUpdate).toHaveBeenCalledWith({ kind: 'placeholder', message: 'Open GoodParts to see your question.', targetUrl: null });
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
    expect(mockUpdateWidget).toHaveBeenLastCalledWith({ kind: 'placeholder', message: 'Open GoodParts to see your question.', targetUrl: null });
  });

  it('applies stored preferences when a prompt arrives during initialization', async () => {
    let resolveRead!: (value: string | null) => void;
    (AsyncStorage.getItem as jest.Mock).mockImplementationOnce(() => new Promise((resolve) => { resolveRead = resolve; }));
    const initializing = initializeCuriosityWidget({ enabled: false });
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'A question' });
    resolveRead('true');
    await initializing;
    expect(mockUpdateWidget).toHaveBeenLastCalledWith({
      kind: 'prompt',
      message: 'A question',
      targetUrl: 'goodparts:///prompt/daily?record=1',
    });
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
    expect(latestPublisher).toHaveBeenCalledWith({ kind: 'placeholder', message: 'Open GoodParts to see your question.', targetUrl: null });
  });

  it('updates prompt and app-lock snapshots', async () => {
    await setCuriosityWidgetEnabled(true);
    updateCuriosityWidgetPrompt({ key: 'daily', text: 'What needs your attention?' });
    await updateCuriosityWidgetAppLock(true);
    expect(mockUpdateWidget).toHaveBeenLastCalledWith({
      kind: 'placeholder',
      message: '1 question waiting',
      targetUrl: null,
    });
    await updateCuriosityWidgetAppLock(false);
    expect(mockUpdateWidget).toHaveBeenLastCalledWith({
      kind: 'prompt',
      message: 'What needs your attention?',
      targetUrl: 'goodparts:///prompt/daily?record=1',
    });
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
    expect(publishNative).toHaveBeenCalledWith({
      kind: 'placeholder',
      message: 'Open GoodParts to see your question.',
      targetUrl: null,
    });
  });
});
