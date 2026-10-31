import AsyncStorage from '@react-native-async-storage/async-storage';
import { isFocusKey, type FocusKey } from '../components/journal/promptGenerator';

// Two onboarding answers captured on-device (sibling of onboardingState) so a
// brand-new user gets personalized prompts before any entry exists. This is a
// transient PROMPT SEED only — firstPart never creates a real IFS part, is never
// written to the parts catalog / journalStore, and never appears on the Parts
// tab. The seed retires naturally once real parts / serverPrompts exist.
const ONBOARDING_PROFILE_KEY = 'goodparts:onboarding-profile';

export interface OnboardingProfile {
  /** The step-4 archetype label (e.g. "Inner Critic"), NOT a real part. */
  firstPart: string | null;
  focus: FocusKey | null;
  /** Epoch ms the backend seed RPC fired, so it never re-fires. */
  seededAt: number | null;
  /**
   * The account these answers were captured for, or null for a profile written before this
   * field existed.
   *
   * The record is one device-wide AsyncStorage key with no account in it, so without this a
   * switch let a NEW account read the previous one's answers and send them to the
   * account-scoped `seed_prompts` RPC — seeding B's prompts from A's onboarding, and stamping
   * the shared `seededAt` so the account that actually needed it never got seeded (GOO-556).
   */
  capturedForUid: string | null;
  /**
   * The starter question chosen on the last onboarding step (GOO-1109): a generated-prompt id
   * (`seed:arch:<slug>:<i>`, `seed:focus:<key>:<i>`, `general:<i>`), never its text. Home shows it
   * as the daily prompt until the first take (firstQuestionChoice). Absent when none was chosen.
   * The ids 1.0.2 and 1.0.3 saved (`seed:part`, `seed:focus:<i>`) still resolve (findPromptById).
   */
  firstQuestionId?: string;
}

export const EMPTY_ONBOARDING_PROFILE: OnboardingProfile = {
  firstPart: null,
  focus: null,
  seededAt: null,
  capturedForUid: null,
};

/**
 * Default-safe read: never throws. Missing key, corrupt JSON, or a non-object
 * payload all yield an empty profile; individual malformed fields fall back to
 * null. Values are normalized so downstream (the seed gate + the seed_prompts
 * RPC) never act on garbage: firstPart is trimmed and blank -> null, and focus is
 * validated against the FocusKey taxonomy (unknown/corrupt key -> null).
 */
export async function getOnboardingProfile(): Promise<OnboardingProfile> {
  try {
    // getItem itself must be inside the try: AsyncStorage can reject (native IO
    // error, quota) and a rejection here would otherwise break the "never throws"
    // contract callers rely on for best-effort reads.
    const raw = await AsyncStorage.getItem(ONBOARDING_PROFILE_KEY);
    if (!raw) return { ...EMPTY_ONBOARDING_PROFILE };
    const parsed: unknown = JSON.parse(raw);
    const obj = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as Record<string, unknown>;
    const firstPart = typeof obj.firstPart === 'string' ? obj.firstPart.trim() : '';
    return {
      firstPart: firstPart.length > 0 ? firstPart : null,
      focus: isFocusKey(obj.focus) ? obj.focus : null,
      seededAt: typeof obj.seededAt === 'number' ? obj.seededAt : null,
      capturedForUid: typeof obj.capturedForUid === 'string' ? obj.capturedForUid : null,
      ...(typeof obj.firstQuestionId === 'string' && obj.firstQuestionId ? { firstQuestionId: obj.firstQuestionId } : {}),
    };
  } catch {
    return { ...EMPTY_ONBOARDING_PROFILE };
  }
}

type ProfileWriteListener = (saved: OnboardingProfile) => void;
// Replaced, never mutated, so a listener that unsubscribes while a write is being announced
// cannot make the announcement skip the listener after it.
let profileWriteListeners: readonly ProfileWriteListener[] = [];

/**
 * Calls `listener` with the saved profile after every profile write lands, until the returned
 * function is called. For a reader that outlives the write: the app-wide prompt options read the
 * profile when the app launches, before onboarding saves the answers, and take each saved profile
 * from this. It arrives before the write's caller resumes, so a screen that caller opens next sees
 * it (GOO-1109). A listener must not throw, because it runs inside saveOnboardingProfile and its
 * callers take a rejection for a failed write.
 */
export function subscribeOnboardingProfile(listener: ProfileWriteListener): () => void {
  profileWriteListeners = [...profileWriteListeners, listener];
  return () => {
    profileWriteListeners = profileWriteListeners.filter((l) => l !== listener);
  };
}

export async function saveOnboardingProfile(profile: OnboardingProfile): Promise<void> {
  await AsyncStorage.setItem(ONBOARDING_PROFILE_KEY, JSON.stringify(profile));
  // Only once the write has landed, so what a listener holds is what was saved.
  profileWriteListeners.forEach((listener) => listener(profile));
}

// The tail of the update queue. Each update waits for the one before it, so none of them reads a
// profile another is about to replace.
let profileUpdates: Promise<void> = Promise.resolve();

/**
 * Changes the stored profile from its latest state: reads it inside the queue, applies `update`,
 * and saves the result, or nothing when `update` returns null. Updates run one at a time, in call
 * order, so a writer that holds a snapshot across other awaits (the seed's ownership claim and
 * stamp) cannot overwrite a newer write with it. Rejects with its own failure; the next update
 * still runs (Copilot on #1048).
 */
export function updateOnboardingProfile(update: (latest: OnboardingProfile) => OnboardingProfile | null): Promise<void> {
  const run = profileUpdates.then(async () => {
    const next = update(await getOnboardingProfile());
    if (next !== null) await saveOnboardingProfile(next);
  });
  profileUpdates = run.catch(() => {});
  return run;
}

/**
 * Drops the starter question chosen in onboarding once a first take is known (GOO-1109), keeping
 * every other answer as it stands when the update runs. Never rejects; a failed write leaves the
 * choice for the next try, and firstQuestionChoice ignores it while takes are known anyway.
 */
export async function clearFirstQuestionChoice(): Promise<void> {
  await updateOnboardingProfile(({ firstQuestionId, ...rest }) => (firstQuestionId === undefined ? null : rest)).catch(() => {});
}

/**
 * Empties the stored answers, through the update queue so a seed stamp already in flight cannot
 * write the old answers back after it, and tells the listeners, so the app-wide prompt options drop
 * them too. For a deleted account (goodparts-auq). Rejects with the write's failure.
 */
export function clearOnboardingProfile(): Promise<void> {
  return updateOnboardingProfile(() => ({ ...EMPTY_ONBOARDING_PROFILE }));
}
