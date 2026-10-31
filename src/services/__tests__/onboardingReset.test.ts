import { forgetOnboarding } from '../onboardingReset';
import { clearFirstCompletionSeen } from '../firstCompletionSeen';
import { clearOnboardingProfile } from '../onboardingProfile';
import { clearOnboardingProgress } from '../onboardingProgress';
import { clearOnboardingComplete } from '../onboardingState';

jest.mock('../onboardingState', () => ({ clearOnboardingComplete: jest.fn() }));
jest.mock('../onboardingProgress', () => ({ clearOnboardingProgress: jest.fn() }));
jest.mock('../onboardingProfile', () => ({ clearOnboardingProfile: jest.fn() }));
jest.mock('../firstCompletionSeen', () => ({ clearFirstCompletionSeen: jest.fn() }));

const clears = [clearOnboardingComplete, clearOnboardingProgress, clearOnboardingProfile, clearFirstCompletionSeen] as jest.Mock[];

beforeEach(() => {
  clears.forEach((clear) => clear.mockReset().mockResolvedValue(undefined));
});

describe('forgetOnboarding', () => {
  it('clears the finished flag, the saved step, the answers and the first-completion handoff', async () => {
    await forgetOnboarding();
    clears.forEach((clear) => expect(clear).toHaveBeenCalledTimes(1));
  });

  it('clears the rest when one write fails, and never rejects', async () => {
    (clearOnboardingProfile as jest.Mock).mockRejectedValue(new Error('disk full'));
    await expect(forgetOnboarding()).resolves.toBeUndefined();
    clears.forEach((clear) => expect(clear).toHaveBeenCalledTimes(1));
  });
});
