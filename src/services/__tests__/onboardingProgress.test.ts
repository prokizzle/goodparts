import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearOnboardingProgress,
  loadOnboardingProgress,
  saveOnboardingProgress,
} from '../onboardingProgress';
import { ONBOARDING_STEP_KEYS } from '../../components/onboarding/onboardingStepCopy';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const removeItem = AsyncStorage.removeItem as jest.Mock;
const KEY = 'goodparts:onboarding-progress';
const stepOf = (key: string) => (ONBOARDING_STEP_KEYS as readonly string[]).indexOf(key);

beforeEach(() => jest.clearAllMocks());

// GOO-1108: App lock unmounts the screens while locked, so onboarding came back on a fresh mount.
describe('onboarding progress', () => {
  it('saves the step by its key, with both answers, on the device', async () => {
    await saveOnboardingProgress({ step: stepOf('first_part'), firstPart: 'The Planner', focus: 'stress' });
    expect(setItem).toHaveBeenCalledWith(KEY, JSON.stringify({ stepKey: 'first_part', firstPart: 'The Planner', focus: 'stress' }));
  });

  it('never saves a step this build does not have', async () => {
    await saveOnboardingProgress({ step: ONBOARDING_STEP_KEYS.length, firstPart: null, focus: null });
    expect(setItem).not.toHaveBeenCalled();
  });

  it('maps the saved key back to this build\'s step, wherever it now sits', async () => {
    getItem.mockResolvedValue(JSON.stringify({ stepKey: 'focus', firstPart: null, focus: 'habits' }));
    expect(await loadOnboardingProgress()).toEqual({ step: stepOf('focus'), firstPart: null, focus: 'habits' });
  });

  // An update that removes or renames a step must not resume at whatever now has its index.
  it('starts at Welcome for a key this build does not know, an old index, or anything it cannot trust', async () => {
    for (const raw of [
      null,
      'not json',
      JSON.stringify(null),
      JSON.stringify({ stepKey: 'retired_step', firstPart: null, focus: null }),
      JSON.stringify({ step: 6, firstPart: null, focus: null }),
      JSON.stringify({ stepKey: 6, firstPart: null, focus: null }),
      JSON.stringify({ stepKey: 'focus', firstPart: 4, focus: null }),
      JSON.stringify({ stepKey: 'focus', firstPart: null, focus: 'weather' }),
    ]) {
      getItem.mockResolvedValueOnce(raw);
      expect(await loadOnboardingProgress()).toBeNull();
    }
  });

  it('starts at Welcome when the read fails', async () => {
    getItem.mockRejectedValue(new Error('read failed'));
    expect(await loadOnboardingProgress()).toBeNull();
  });

  it('clears it', async () => {
    await clearOnboardingProgress();
    expect(removeItem).toHaveBeenCalledWith(KEY);
  });
});
