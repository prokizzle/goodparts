import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { curiosityWidgetSnapshot, type CuriosityWidgetPrompt } from './curiosityWidgetPolicy';

const ENABLED_KEY = 'goodparts:curiosity-widget-enabled';

/**
 * GOO-1118: on by default (Nick, 2026-10-15). Only a preference that was never set takes the
 * default, and the default is never written, so a stored value is always the user's own choice.
 * App lock still replaces the question with the locked placeholder.
 */
function enabledFromStored(stored: string | null): boolean {
  return stored === null || stored === 'true';
}
type WidgetSnapshotPublisher = (snapshot: ReturnType<typeof curiosityWidgetSnapshot>) => void;
type WidgetNativeModule = { updateCuriosityQuestionWidget: WidgetSnapshotPublisher };
type WidgetModuleLoader = () => WidgetNativeModule;

// Null until the stored preference has been read. With the widget on by default, publishing a
// guessed off (or on) before the read would flash the wrong state on cold launch (PR #1061).
let enabled: boolean | null = null;
let appLockEnabled = true;
let currentPrompt: CuriosityWidgetPrompt | null = null;
let snapshotPublisher: WidgetSnapshotPublisher | null = null;
let loadWidgetModule: WidgetModuleLoader = () => require('./curiosityWidgetNative') as WidgetNativeModule;
let stateVersion = 0;
let publicationVersion = 0;

async function publishSnapshot(privacyCritical = false): Promise<void> {
  if (Platform.OS !== 'ios') return;
  // Before the read, only a privacy clear goes out; the widget keeps its last state otherwise.
  // Such a clear is app lock turning on, and the locked placeholder holds no prompt either way.
  if (enabled === null && !privacyCritical) return;
  const version = ++publicationVersion;
  const snapshot = curiosityWidgetSnapshot({ enabled: enabled ?? true, appLockEnabled, prompt: currentPrompt });
  try {
    if (snapshotPublisher) {
      snapshotPublisher(snapshot);
    } else {
      const { updateCuriosityQuestionWidget } = loadWidgetModule();
      if (version !== publicationVersion) return;
      updateCuriosityQuestionWidget(snapshot);
    }
  } catch (error) {
    if (privacyCritical) throw error;
    // Ordinary refresh failures must not interfere with the app's prompt or recording flow.
  }
}

export function setCuriosityWidgetSnapshotPublisher(publisher: WidgetSnapshotPublisher | null): void {
  snapshotPublisher = publisher;
}

export function setCuriosityWidgetModuleLoader(loader: WidgetModuleLoader | null): void {
  loadWidgetModule = loader ?? (() => require('./curiosityWidgetNative') as WidgetNativeModule);
}

export async function initializeCuriosityWidget(appLock: { enabled: boolean }): Promise<void> {
  const version = stateVersion;
  // An unreadable preference fails closed: it is not the same as one that was never set.
  const storedEnabled = await AsyncStorage.getItem(ENABLED_KEY).then(enabledFromStored, () => false);
  if (version !== stateVersion) {
    // A newer change won. Its app-lock value stands, but if it set no preference, this read is
    // still the only one, so take it rather than leave the widget unpublished.
    if (enabled !== null) return;
    enabled = storedEnabled;
    await publishSnapshot(appLockEnabled || !enabled);
    return;
  }
  enabled = storedEnabled;
  appLockEnabled = appLock.enabled;
  stateVersion += 1;
  await publishSnapshot(appLockEnabled || !enabled);
}

export async function getCuriosityWidgetEnabled(): Promise<boolean> {
  return enabledFromStored(await AsyncStorage.getItem(ENABLED_KEY));
}

export async function setCuriosityWidgetEnabled(next: boolean): Promise<void> {
  await AsyncStorage.setItem(ENABLED_KEY, next ? 'true' : 'false');
  enabled = next;
  stateVersion += 1;
  await publishSnapshot(!next);
}

export function updateCuriosityWidgetPrompt(prompt: CuriosityWidgetPrompt | null): void {
  // goodparts-bs5 (PERF-02): the home-prompt provider calls this on most store changes. The same
  // question again is not a new timeline.
  if (prompt?.key === currentPrompt?.key && prompt?.text === currentPrompt?.text) return;
  currentPrompt = prompt;
  void publishSnapshot();
}

export async function updateCuriosityWidgetAppLock(enabled: boolean): Promise<void> {
  appLockEnabled = enabled;
  stateVersion += 1;
  await publishSnapshot(enabled);
}
