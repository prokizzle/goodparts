import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { curiosityWidgetSnapshot, type CuriosityWidgetPrompt } from './curiosityWidgetPolicy';

const ENABLED_KEY = 'goodparts:curiosity-widget-enabled';
type WidgetSnapshotPublisher = (snapshot: ReturnType<typeof curiosityWidgetSnapshot>) => void;
type WidgetNativeModule = { updateCuriosityQuestionWidget: WidgetSnapshotPublisher };
type WidgetModuleLoader = () => WidgetNativeModule;

let enabled = false;
let appLockEnabled = true;
let currentPrompt: CuriosityWidgetPrompt | null = null;
let snapshotPublisher: WidgetSnapshotPublisher | null = null;
let loadWidgetModule: WidgetModuleLoader = () => require('./curiosityWidgetNative') as WidgetNativeModule;
let stateVersion = 0;
let publicationVersion = 0;

async function publishSnapshot(privacyCritical = false): Promise<void> {
  if (Platform.OS !== 'ios') return;
  const version = ++publicationVersion;
  const snapshot = curiosityWidgetSnapshot({ enabled, appLockEnabled, prompt: currentPrompt });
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
  const storedEnabled = await AsyncStorage.getItem(ENABLED_KEY).catch(() => null);
  if (version !== stateVersion) return;
  enabled = storedEnabled === 'true';
  appLockEnabled = appLock.enabled;
  stateVersion += 1;
  await publishSnapshot(appLockEnabled || !enabled);
}

export async function getCuriosityWidgetEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(ENABLED_KEY)) === 'true';
}

export async function setCuriosityWidgetEnabled(next: boolean): Promise<void> {
  await AsyncStorage.setItem(ENABLED_KEY, next ? 'true' : 'false');
  enabled = next;
  stateVersion += 1;
  await publishSnapshot(!next);
}

export function updateCuriosityWidgetPrompt(prompt: CuriosityWidgetPrompt | null): void {
  currentPrompt = prompt;
  void publishSnapshot();
}

export async function updateCuriosityWidgetAppLock(enabled: boolean): Promise<void> {
  appLockEnabled = enabled;
  stateVersion += 1;
  await publishSnapshot(enabled);
}
