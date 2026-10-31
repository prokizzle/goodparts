import AsyncStorage from '@react-native-async-storage/async-storage';
import { clearFirstCompletionSeen, hasSeenFirstCompletion, markFirstCompletionSeen } from '../firstCompletionSeen';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const KEY = 'goodparts:first-completion-seen';

describe('hasSeenFirstCompletion', () => {
  it('is true only for the exact stored "true"', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue('true');
    expect(await hasSeenFirstCompletion()).toBe(true);
  });

  it('is false for anything else stored', async () => {
    for (const stored of ['false', '1', 'TRUE', '']) {
      (AsyncStorage.getItem as jest.Mock).mockResolvedValue(stored);
      expect(await hasSeenFirstCompletion()).toBe(false);
    }
  });

  it('is false when nothing is stored, so a fresh device gets the moment', async () => {
    (AsyncStorage.getItem as jest.Mock).mockResolvedValue(null);
    expect(await hasSeenFirstCompletion()).toBe(false);
  });
});

describe('markFirstCompletionSeen', () => {
  it('writes the flag', async () => {
    (AsyncStorage.setItem as jest.Mock).mockResolvedValue(undefined);
    await markFirstCompletionSeen();
    expect(AsyncStorage.setItem).toHaveBeenCalledWith(KEY, 'true');
  });

  it('uses a key distinct from the onboarding flag', async () => {
    // Sharing a key would make completing onboarding suppress the handoff, or vice versa.
    expect(KEY).not.toBe('goodparts:onboarding-complete');
  });
});

describe('clearFirstCompletionSeen', () => {
  it("removes the flag, so a deleted account's replacement gets the moment (goodparts-auq)", async () => {
    await clearFirstCompletionSeen();
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith(KEY);
  });
});
