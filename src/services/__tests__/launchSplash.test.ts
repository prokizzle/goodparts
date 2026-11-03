import { LAUNCH_SPLASH_MS, launchSplashHoldMs, takeFirstLaunchShowing } from '../launchSplash';

describe('takeFirstLaunchShowing (GOO-1108)', () => {
  it('is the launch once per process, so an unlock remount does not replay the splash', () => {
    expect(takeFirstLaunchShowing()).toBe(true);
    expect(takeFirstLaunchShowing()).toBe(false);
    expect(takeFirstLaunchShowing()).toBe(false);
  });
});

// goodparts-avw: the splash gate Nick approved on 2026-11-03.
describe('launchSplashHoldMs', () => {
  const first = { firstShowing: true, onboardingComplete: false, reduceMotion: false };

  it('holds the splash on a first launch before onboarding', () => {
    expect(launchSplashHoldMs(first)).toBe(LAUNCH_SPLASH_MS);
  });

  it('skips it once onboarding is complete, whatever Reduce Motion says', () => {
    for (const reduceMotion of [false, true, null]) {
      expect(launchSplashHoldMs({ ...first, onboardingComplete: true, reduceMotion })).toBe(0);
    }
  });

  it('skips it when Reduce Motion is on', () => {
    expect(launchSplashHoldMs({ ...first, reduceMotion: true })).toBe(0);
  });

  it('waits for the Reduce Motion check before holding', () => {
    expect(launchSplashHoldMs({ ...first, reduceMotion: null })).toBeNull();
  });

  it('never holds after the launch: an App lock remount only checks onboarding', () => {
    expect(launchSplashHoldMs({ ...first, firstShowing: false, reduceMotion: null })).toBe(0);
  });
});
