import { LAUNCH_SPLASH_MS, takeLaunchSplashMs } from '../launchSplash';

describe('takeLaunchSplashMs (GOO-1108)', () => {
  it('holds the splash once per process, so an unlock remount does not replay it', () => {
    expect(takeLaunchSplashMs()).toBe(LAUNCH_SPLASH_MS);
    expect(takeLaunchSplashMs()).toBe(0);
    expect(takeLaunchSplashMs()).toBe(0);
  });
});
