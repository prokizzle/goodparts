import AsyncStorage from '@react-native-async-storage/async-storage';
import { setCachedEyesClosedRecordingEnabled } from './eyesClosedMode';

const EYES_CLOSED_KEY = 'goodparts:eyesClosedRecording';
let revision = 0;

export async function loadEyesClosedRecordingPreference(): Promise<boolean> {
  const readRevision = revision;
  const enabled = (await AsyncStorage.getItem(EYES_CLOSED_KEY)) === 'true';
  if (readRevision === revision) setCachedEyesClosedRecordingEnabled(enabled);
  return enabled;
}

export async function setEyesClosedRecordingEnabled(next: boolean): Promise<void> {
  revision += 1;
  await AsyncStorage.setItem(EYES_CLOSED_KEY, next ? 'true' : 'false');
  setCachedEyesClosedRecordingEnabled(next);
}
