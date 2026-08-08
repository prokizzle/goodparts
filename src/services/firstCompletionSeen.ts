import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Whether the one-time "your first entry came back" handoff has already fired (GOO-381).
 *
 * Device-scoped, not account-scoped, and deliberately so. The thing being remembered is
 * "this person has seen what enrichment produces" — a fact about the human, not about the
 * row. Signing out and back in, or deleting the account and starting fresh, does not
 * un-teach them, and re-running the moment would read as the app having forgotten.
 *
 * Mirrors `onboardingState`, which stores its flag the same way for the same reason.
 */
const FIRST_COMPLETION_SEEN_KEY = 'goodparts:first-completion-seen';

export async function hasSeenFirstCompletion(): Promise<boolean> {
  return (await AsyncStorage.getItem(FIRST_COMPLETION_SEEN_KEY)) === 'true';
}

export async function markFirstCompletionSeen(): Promise<void> {
  await AsyncStorage.setItem(FIRST_COMPLETION_SEEN_KEY, 'true');
}
