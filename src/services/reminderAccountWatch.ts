import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * The account the question reminders last served (GOO-585), on the device, so a change of account
 * is noticed even when it happened while nothing was watching: useReminderQuestions sits inside the
 * app lock gate, which unmounts it while the app is locked, and a cold launch starts it fresh.
 */
const LAST_UID_KEY = 'goodparts:reminder-last-uid';

/**
 * Notes the signed-in account, and clears the last one's reminder state first when it was another.
 * A null uid notes nothing: it is also what a launch reads before the session is restored, and the
 * hook handles a sign-out it sees itself. Resolves true when it cleared. Never rejects.
 */
export async function noteReminderAccount(uid: string | null, clear: () => Promise<void>): Promise<boolean> {
  if (uid === null) return false;
  let last: string | null = null;
  try {
    last = await AsyncStorage.getItem(LAST_UID_KEY);
  } catch {
    // Unreadable: nothing to compare with; the next launch reads it again.
  }
  if (last === uid) return false;
  const cleared = last !== null;
  if (cleared) await clear();
  try {
    await AsyncStorage.setItem(LAST_UID_KEY, uid);
  } catch {
    // The next launch compares again and clears again, which is harmless.
  }
  return cleared;
}
