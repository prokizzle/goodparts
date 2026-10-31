import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearFirstQuestionChoice,
  clearOnboardingProfile,
  getOnboardingProfile,
  saveOnboardingProfile,
  subscribeOnboardingProfile,
  updateOnboardingProfile,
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

// GOO-1109: the starter question picked on the last onboarding step.
describe('firstQuestionId', () => {
  it('reads the chosen question when one was saved', async () => {
    getItem.mockResolvedValueOnce(JSON.stringify({ firstPart: null, focus: null, seededAt: null, firstQuestionId: 'general:3' }));
    expect((await getOnboardingProfile()).firstQuestionId).toBe('general:3');
  });

  it('leaves it out when none was chosen or the value is not a usable id', async () => {
    for (const firstQuestionId of [undefined, 7, '']) {
      getItem.mockResolvedValueOnce(JSON.stringify({ firstPart: null, focus: null, seededAt: null, firstQuestionId }));
      expect(await getOnboardingProfile()).not.toHaveProperty('firstQuestionId');
    }
  });
});

describe('clearFirstQuestionChoice', () => {
  it('drops only the chosen question, keeping every other answer as stored now', async () => {
    getItem.mockResolvedValueOnce(JSON.stringify({ firstPart: 'Inner Critic', focus: 'stress', seededAt: 9, capturedForUid: 'u1', firstQuestionId: 'general:3' }));
    await clearFirstQuestionChoice();
    expect(setItem).toHaveBeenCalledWith(
      'goodparts:onboarding-profile',
      JSON.stringify({ firstPart: 'Inner Critic', focus: 'stress', seededAt: 9, capturedForUid: 'u1' }),
    );
  });

  it('writes nothing when no question is held', async () => {
    getItem.mockResolvedValueOnce(JSON.stringify({ firstPart: null, focus: null, seededAt: null }));
    await clearFirstQuestionChoice();
    expect(setItem).not.toHaveBeenCalled();
  });

  it('never rejects: a failed write leaves the choice for the next try', async () => {
    getItem.mockResolvedValueOnce(JSON.stringify({ firstPart: null, focus: null, seededAt: null, firstQuestionId: 'general:3' }));
    setItem.mockRejectedValueOnce(new Error('quota exceeded'));
    await expect(clearFirstQuestionChoice()).resolves.toBeUndefined();
  });
});

// Copilot on #1048: the seed writer and the clear each read, await, then write. Run side by side,
// the later write came from a snapshot taken before the earlier one landed.
describe('updateOnboardingProfile', () => {
  /** Device storage in memory, so a write is there for the read after it. */
  const useMemoryStorage = (initial: Record<string, unknown>) => {
    let stored: string | null = JSON.stringify(initial);
    getItem.mockImplementation(async () => stored);
    setItem.mockImplementation(async (_key: string, value: string) => {
      stored = value;
    });
    return () => JSON.parse(stored as string) as Record<string, unknown>;
  };

  it('runs each update on the latest profile, so a seed stamp beside the clear keeps both', async () => {
    const read = useMemoryStorage({ firstPart: 'Inner Critic', focus: 'stress', seededAt: null, capturedForUid: 'u1', firstQuestionId: 'general:3' });

    await Promise.all([
      clearFirstQuestionChoice(),
      updateOnboardingProfile((latest) => ({ ...latest, seededAt: 77 })),
    ]);

    expect(read()).toEqual({ firstPart: 'Inner Critic', focus: 'stress', seededAt: 77, capturedForUid: 'u1' });
  });

  it('writes nothing when the update returns null', async () => {
    useMemoryStorage({ firstPart: null, focus: null, seededAt: null, capturedForUid: null });
    await updateOnboardingProfile(() => null);
    expect(setItem).not.toHaveBeenCalled();
  });

  it('rejects with its own failure and still runs the next update', async () => {
    const read = useMemoryStorage({ firstPart: null, focus: null, seededAt: null, capturedForUid: null });
    setItem.mockRejectedValueOnce(new Error('quota exceeded'));

    await expect(updateOnboardingProfile((latest) => ({ ...latest, seededAt: 1 }))).rejects.toThrow('quota exceeded');
    await updateOnboardingProfile((latest) => ({ ...latest, seededAt: 2 }));

    expect(read().seededAt).toBe(2);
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
    // With what was saved, so a reader can apply it without reading again (GOO-1109).
    expect(first).toHaveBeenCalledWith(EMPTY_ONBOARDING_PROFILE);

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

describe('clearOnboardingProfile', () => {
  const stored: OnboardingProfile = { firstPart: 'Inner Critic', focus: null, seededAt: 1, capturedForUid: 'uid-a', firstQuestionId: 'general:0' };

  it('saves an empty profile and tells the listeners, so no answer outlives a deleted account (goodparts-auq)', async () => {
    getItem.mockResolvedValue(JSON.stringify(stored));
    setItem.mockResolvedValue(undefined);
    const heard: OnboardingProfile[] = [];
    const stop = subscribeOnboardingProfile((saved) => heard.push(saved));
    await clearOnboardingProfile();
    stop();
    expect(setItem).toHaveBeenCalledWith('goodparts:onboarding-profile', JSON.stringify(EMPTY_ONBOARDING_PROFILE));
    expect(heard).toEqual([EMPTY_ONBOARDING_PROFILE]);
  });

  it('runs after an update already queued, so that update cannot write the old answers back', async () => {
    getItem.mockResolvedValue(JSON.stringify(stored));
    setItem.mockResolvedValue(undefined);
    const stamping = updateOnboardingProfile((latest) => ({ ...latest, seededAt: 2 }));
    const clearing = clearOnboardingProfile();
    await Promise.all([stamping, clearing]);
    expect(setItem.mock.calls.map(([, value]) => JSON.parse(value).firstPart)).toEqual(['Inner Critic', null]);
  });

  it("rejects with the write's failure", async () => {
    getItem.mockResolvedValue(null);
    setItem.mockRejectedValue(new Error('disk full'));
    await expect(clearOnboardingProfile()).rejects.toThrow('disk full');
  });
});
