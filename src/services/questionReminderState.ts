import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AskedQuestion } from './questionReminder';

// The question reminder scheduled last, and the one shown before it (GOO-585), so the next plan
// does not ask the same question twice in a row. A key only (prompt id or subject, and the words),
// on the device only.
const ASKED_KEY = 'goodparts:reminder-question-asked';

const keyOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string';

/** The stored record, or null when none, corrupt or unreadable. Never rejects. */
export async function getAskedQuestion(): Promise<AskedQuestion | null> {
  try {
    const parsed: unknown = JSON.parse((await AsyncStorage.getItem(ASKED_KEY)) ?? 'null');
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { key, atMs, firedKey } = parsed as Record<string, unknown>;
    return keyOrNull(key) && typeof atMs === 'number' && keyOrNull(firedKey) ? { key, atMs, firedKey } : null;
  } catch {
    return null;
  }
}

/** Saves it, or clears it for null. Never rejects: a lost record risks one repeat, nothing more. */
export async function saveAskedQuestion(asked: AskedQuestion | null): Promise<void> {
  try {
    if (asked === null) await AsyncStorage.removeItem(ASKED_KEY);
    else await AsyncStorage.setItem(ASKED_KEY, JSON.stringify(asked));
  } catch {
    // The next plan may repeat the last question once.
  }
}
