import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearOnboardingComplete, hasCompletedOnboarding, markOnboardingComplete } from '../onboardingState';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

describe('hasCompletedOnboarding', () => {
  it('returns true when stored value is "true"', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue('true');
    expect(await hasCompletedOnboarding()).toBe(true);
  });

  it('returns false when stored value is anything else', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue('false');
    expect(await hasCompletedOnboarding()).toBe(false);
  });

  it('returns false when nothing is stored', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    expect(await hasCompletedOnboarding()).toBe(false);
  });
});

describe('markOnboardingComplete', () => {
  it('writes "true" to AsyncStorage', async () => {
    await markOnboardingComplete();
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      'goodparts:onboarding-complete',
      'true',
    );
  });
});

describe('clearOnboardingComplete', () => {
  it('removes the flag, so the root route opens onboarding again (goodparts-auq)', async () => {
    await clearOnboardingComplete();
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith('goodparts:onboarding-complete');
  });
});
