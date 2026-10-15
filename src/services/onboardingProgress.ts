import AsyncStorage from '@react-native-async-storage/async-storage';
import { FOCUS_OPTIONS, type FocusKey } from '../components/journal/promptGenerator';
import { ONBOARDING_STEP_KEYS } from '../components/onboarding/onboardingStepCopy';

/**
 * Where onboarding is, kept on the device so a fresh mount resumes there (GOO-1108). App lock
 * unmounts every screen while it is locked, and the step lived in component state, so unlocking
 * mid-onboarding started it over, or (before the root Stack listed `index` first) dropped the
 * person on the journal with onboarding unfinished.
 *
 * The step is stored as its key (ONBOARDING_STEP_KEYS), not its index: an update that adds or
 * reorders steps must not resume at another step, or past a consent card it added. A key this
 * build does not know starts at Welcome.
 *
 * Stays on the device: the first-part answer is the person's own words about themselves. It is
 * never sent anywhere, and it is cleared when onboarding finishes and when the account is deleted.
 */
const ONBOARDING_PROGRESS_KEY = 'goodparts:onboarding-progress';

export interface OnboardingProgress {
  /** The step's index in this build's ONBOARDING_STEP_KEYS. */
  step: number;
  firstPart: string | null;
  focus: FocusKey | null;
}

const FOCUS_KEYS: readonly string[] = FOCUS_OPTIONS.map((option) => option.key);

const STEP_KEYS: readonly string[] = ONBOARDING_STEP_KEYS;

function progressFrom(value: unknown): OnboardingProgress | null {
  if (typeof value !== 'object' || value === null) return null;
  const { stepKey, firstPart, focus } = value as Record<string, unknown>;
  const step = typeof stepKey === 'string' ? STEP_KEYS.indexOf(stepKey) : -1;
  if (step < 0) return null;
  if (firstPart !== null && typeof firstPart !== 'string') return null;
  if (focus !== null && !(typeof focus === 'string' && FOCUS_KEYS.includes(focus))) return null;
  return { step, firstPart, focus: focus as FocusKey | null };
}

/** The saved progress, or null to start at Welcome: nothing saved, or nothing this build can use. */
export async function loadOnboardingProgress(): Promise<OnboardingProgress | null> {
  try {
    const raw = await AsyncStorage.getItem(ONBOARDING_PROGRESS_KEY);
    if (raw === null) return null;
    return progressFrom(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function saveOnboardingProgress({ step, firstPart, focus }: OnboardingProgress): Promise<void> {
  const stepKey = ONBOARDING_STEP_KEYS[step];
  // A step this build does not have is never saved: there is nothing to resume to.
  if (stepKey === undefined) return;
  await AsyncStorage.setItem(ONBOARDING_PROGRESS_KEY, JSON.stringify({ stepKey, firstPart, focus }));
}

export async function clearOnboardingProgress(): Promise<void> {
  await AsyncStorage.removeItem(ONBOARDING_PROGRESS_KEY);
}
