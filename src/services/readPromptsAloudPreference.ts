import AsyncStorage from '@react-native-async-storage/async-storage';
import { setCachedReadPromptsAloudEnabled } from './readPromptsAloudMode';

/** Loads and saves the "Read prompts aloud" opt-in (GOO-739); loaded at launch, like Eyes-closed. */
const READ_PROMPTS_ALOUD_KEY = 'goodparts:readPromptsAloud';
let revision = 0;

export async function loadReadPromptsAloudPreference(): Promise<boolean> {
  const readRevision = revision;
  const stored = (await AsyncStorage.getItem(READ_PROMPTS_ALOUD_KEY)) === 'true';
  // A toggle saved while this read was in flight is newer than what the read found.
  if (readRevision === revision) setCachedReadPromptsAloudEnabled(stored);
  return stored;
}

export async function setReadPromptsAloudEnabled(next: boolean): Promise<void> {
  revision += 1;
  await AsyncStorage.setItem(READ_PROMPTS_ALOUD_KEY, next ? 'true' : 'false');
  setCachedReadPromptsAloudEnabled(next);
}
