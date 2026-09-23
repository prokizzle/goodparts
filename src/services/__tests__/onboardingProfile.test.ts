import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getOnboardingProfile,
  saveOnboardingProfile,
  subscribeOnboardingProfile,
  EMPTY_ONBOARDING_PROFILE,
  type OnboardingProfile,
} from '../onboardingProfile';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;

beforeEach(() => {
  getItem.mockReset();
  setItem.mockReset();
});

describe('EMPTY_ONBOARDING_PROFILE', () => {
  it('is all-null', () => {
    expect(EMPTY_ONBOARDING_PROFILE).toEqual({
      firstPart: null,
      focus: null,
      seededAt: null,
      capturedForUid: null,
    });
  });
});

describe('getOnboardingProfile', () => {
  it('returns an empty profile when nothing is stored', async () => {
    getItem.mockResolvedValue(null);
    expect(await getOnboardingProfile()).toEqual(EMPTY_ONBOARDING_PROFILE);
  });

  it('returns a stored, fully-populated profile', async () => {
    getItem.mockResolvedValue(
      JSON.stringify({ firstPart: 'Inner Critic', focus: 'stress', seededAt: 1720000000000 }),
    );
    expect(await getOnboardingProfile()).toEqual({
      firstPart: 'Inner Critic',
      focus: 'stress',
      seededAt: 1720000000000,
      capturedForUid: null,
    });
  });

  it('nulls out individually malformed fields', async () => {
    getItem.mockResolvedValue(
      JSON.stringify({ firstPart: 42, focus: true, seededAt: 'nope' }),
    );
    expect(await getOnboardingProfile()).toEqual(EMPTY_ONBOARDING_PROFILE);
  });

  it('trims firstPart and nulls a blank/whitespace value', async () => {
    getItem.mockResolvedValue(
      JSON.stringify({ firstPart: '  Inner Critic  ', focus: 'stress', seededAt: null }),
    );
    expect(await getOnboardingProfile()).toEqual({
      firstPart: 'Inner Critic',
      focus: 'stress',
      seededAt: null,
      capturedForUid: null,
    });

    getItem.mockResolvedValue(JSON.stringify({ firstPart: '   ', focus: null, seededAt: null }));
    expect((await getOnboardingProfile()).firstPart).toBeNull();
  });

  it('nulls a focus value outside the known taxonomy', async () => {
    getItem.mockResolvedValue(
      JSON.stringify({ firstPart: 'The Withdrawer', focus: 'bogus', seededAt: null }),
    );
    expect(await getOnboardingProfile()).toEqual({
      firstPart: 'The Withdrawer',
      focus: null,
      seededAt: null,
      capturedForUid: null,
    });
  });

  it('falls back to empty on corrupt JSON', async () => {
    getItem.mockResolvedValue('{not json');
    expect(await getOnboardingProfile()).toEqual(EMPTY_ONBOARDING_PROFILE);
  });

  it('falls back to empty when the parsed value is not an object', async () => {
    getItem.mockResolvedValue('123');
    expect(await getOnboardingProfile()).toEqual(EMPTY_ONBOARDING_PROFILE);
  });

  it('falls back to empty when the parsed value is null', async () => {
    getItem.mockResolvedValue('null');
    expect(await getOnboardingProfile()).toEqual(EMPTY_ONBOARDING_PROFILE);
  });

  it('falls back to empty (never throws) when AsyncStorage.getItem rejects', async () => {
    getItem.mockRejectedValue(new Error('native IO error'));
    await expect(getOnboardingProfile()).resolves.toEqual(EMPTY_ONBOARDING_PROFILE);
  });
});

describe('capturedForUid', () => {
  it('reads the account the answers were captured for', async () => {
    getItem.mockResolvedValueOnce(
      JSON.stringify({ firstPart: 'Inner Critic', focus: 'stress', seededAt: null, capturedForUid: 'user-a' }),
    );
    expect((await getOnboardingProfile()).capturedForUid).toBe('user-a');
  });

  it('nulls a non-string account, like every other field', async () => {
    // A corrupt value must not be compared against a real uid: `42 !== 'user-a'` would refuse
    // to seed forever rather than fall back to the legacy "unknown account" behaviour.
    getItem.mockResolvedValueOnce(
      JSON.stringify({ firstPart: 'Inner Critic', focus: 'stress', seededAt: null, capturedForUid: 42 }),
    );
    expect((await getOnboardingProfile()).capturedForUid).toBeNull();
  });
});

describe('saveOnboardingProfile', () => {
  it('persists the profile as JSON under the sibling key', async () => {
    const profile: OnboardingProfile = {
      firstPart: 'The Perfectionist',
      focus: 'habits',
      seededAt: null,
      capturedForUid: 'user-a',
    };
    await saveOnboardingProfile(profile);
    expect(setItem).toHaveBeenCalledWith('goodparts:onboarding-profile', JSON.stringify(profile));
  });
});

describe('subscribeOnboardingProfile', () => {
  it('announces a write to every subscriber once it has landed, until each unsubscribes', async () => {
    let landWrite: () => void = () => {};
    setItem.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        landWrite = resolve;
      }),
    );
    const first = jest.fn();
    const second = jest.fn();
    const stopFirst = subscribeOnboardingProfile(first);
    const stopSecond = subscribeOnboardingProfile(second);

    const saving = saveOnboardingProfile(EMPTY_ONBOARDING_PROFILE);
    await Promise.resolve();
    // Not before the write lands: a subscriber re-reads, and must read what was saved.
    expect(first).not.toHaveBeenCalled();
    landWrite();
    await saving;
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    stopFirst();
    await saveOnboardingProfile(EMPTY_ONBOARDING_PROFILE);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(2);
    stopSecond();
  });

  it('announces nothing when the write fails', async () => {
    setItem.mockRejectedValueOnce(new Error('quota exceeded'));
    const listener = jest.fn();
    const stop = subscribeOnboardingProfile(listener);

    await expect(saveOnboardingProfile(EMPTY_ONBOARDING_PROFILE)).rejects.toThrow('quota exceeded');

    expect(listener).not.toHaveBeenCalled();
    stop();
  });
});
