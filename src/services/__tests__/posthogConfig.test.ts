import {
  assertConsentGated,
  assertGeoipDisabled,
  assertReplayDisabled,
  buildGoodPartsPostHogOptions,
  minimalAppProperties,
  resolvePostHogBootstrap,
} from '../posthogConfig';
import { goodPartsBeforeSend } from '../posthogBeforeSend';

/** Every option GoodParts hands the SDK (GOO-773, GOO-867, GOO-776). */
function expectedOptions(host: string) {
  return {
    host,
    enableSessionReplay: false,
    captureAppLifecycleEvents: false,
    disableGeoip: true,
    defaultOptIn: false,
    personProfiles: 'identified_only',
    setDefaultPersonProperties: false,
    preloadFeatureFlags: false,
    disableRemoteFeatureFlags: true,
    disableRemoteConfig: true,
    disableSurveys: true,
    errorTracking: { autocapture: false },
    capturePushNotificationOpened: false,
    before_send: goodPartsBeforeSend,
    customAppProperties: minimalAppProperties,
  };
}

describe('assertReplayDisabled', () => {
  it('accepts the GoodParts baseline config', () => {
    expect(() =>
      assertReplayDisabled({
      host: 'https://us.i.posthog.com',
      enableSessionReplay: false,
      captureAppLifecycleEvents: false,
      }),
    ).not.toThrow();
  });

  it('rejects a replay-enabled fixture', () => {
    expect(() =>
      assertReplayDisabled({
        host: 'https://us.i.posthog.com',
        enableSessionReplay: true,
      }),
    ).toThrow('Session replay must stay disabled in GoodParts.');
  });

  it('rejects replay configuration even when the main toggle is false', () => {
    expect(() =>
      assertReplayDisabled({
        host: 'https://us.i.posthog.com',
        enableSessionReplay: false,
        sessionReplayConfig: { endpoint: '/should-not-exist' },
      }),
    ).toThrow('Session replay config must stay unset in GoodParts.');
  });

  it('rejects automatic lifecycle capture', () => {
    expect(() =>
      assertReplayDisabled({
        enableSessionReplay: false,
        captureAppLifecycleEvents: true,
      }),
    ).toThrow('PostHog lifecycle capture must stay disabled in GoodParts.');
  });
});

describe('buildGoodPartsPostHogOptions', () => {
  it('pins the PostHog host and keeps replay hard-off', () => {
    expect(buildGoodPartsPostHogOptions('https://eu.i.posthog.com')).toEqual(
      expectedOptions('https://eu.i.posthog.com'),
    );
  });

  it('turns GeoIP enrichment off (GOO-867)', () => {
    expect(buildGoodPartsPostHogOptions('https://eu.i.posthog.com').disableGeoip).toBe(true);
  });
});

describe('assertGeoipDisabled', () => {
  it('accepts options with GeoIP disabled', () => {
    expect(() => assertGeoipDisabled({ disableGeoip: true })).not.toThrow();
  });

  it('rejects options that leave GeoIP at the SDK default', () => {
    expect(() => assertGeoipDisabled({})).toThrow('GeoIP');
    expect(() => assertGeoipDisabled({ disableGeoip: false })).toThrow('GeoIP');
  });
});

describe('resolvePostHogBootstrap', () => {
  it('disables analytics when both the API key and host are absent', () => {
    expect(resolvePostHogBootstrap({})).toEqual({
      enabled: false,
      reason: 'missing_api_key_and_host',
      projectId: undefined,
    });
  });

  it('disables analytics when the host is absent even if the API key exists', () => {
    expect(resolvePostHogBootstrap({ apiKey: 'phc_test_key' })).toEqual({
      enabled: false,
      reason: 'missing_host',
      projectId: undefined,
    });
  });

  it('treats a whitespace-only API key as missing', () => {
    expect(
      resolvePostHogBootstrap({
        apiKey: '  ',
        host: 'https://us.i.posthog.com',
      }),
    ).toEqual({
      enabled: false,
      reason: 'missing_api_key',
      projectId: undefined,
    });
  });

  it('trims whitespace and returns the boot payload only when both values are present', () => {
    expect(
      resolvePostHogBootstrap({
        apiKey: '  phc_test_key  ',
        host: '\nhttps://us.i.posthog.com\t',
        projectId: ' goo-773-project ',
      }),
    ).toEqual({
      enabled: true,
      apiKey: 'phc_test_key',
      projectId: 'goo-773-project',
      options: expectedOptions('https://us.i.posthog.com'),
    });
  });
});

describe('the consent gate config (GOO-776)', () => {
  const options = buildGoodPartsPostHogOptions('https://us.i.posthog.com');

  it('builds a client that captures nothing until consent opts it in', () => {
    expect(options.defaultOptIn).toBe(false);
  });

  it('creates no person profile for an anonymous id and sends no default person properties', () => {
    expect(options.personProfiles).toBe('identified_only');
    expect(options.setDefaultPersonProperties).toBe(false);
  });

  it('turns off feature flags, remote config and surveys, each of which calls PostHog on its own', () => {
    expect(options.preloadFeatureFlags).toBe(false);
    expect(options.disableRemoteFeatureFlags).toBe(true);
    expect(options.disableRemoteConfig).toBe(true);
    expect(options.disableSurveys).toBe(true);
  });

  it('turns off exception autocapture and push-open capture', () => {
    expect(options.errorTracking).toEqual({ autocapture: false });
    expect(options.capturePushNotificationOpened).toBe(false);
  });

  it('routes every event through the allowlisting before_send', () => {
    expect(options.before_send).toBe(goodPartsBeforeSend);
  });

  it('keeps no device fact but the OS and the app version', () => {
    expect(
      options.customAppProperties({
        $os_name: 'iOS',
        $app_version: '1.4.0',
        $device_name: "Nick's iPhone",
        $device_model: 'iPhone16,1',
        $locale: 'en-US',
        $timezone: 'America/Los_Angeles',
      } as never),
    ).toEqual({ $os_name: 'iOS', $app_version: '1.4.0' });
    expect(minimalAppProperties({})).toEqual({ $os_name: null, $app_version: null });
  });
});

describe('assertConsentGated', () => {
  const gated = {
    defaultOptIn: false,
    personProfiles: 'identified_only',
    setDefaultPersonProperties: false,
    preloadFeatureFlags: false,
    disableRemoteFeatureFlags: true,
    disableRemoteConfig: true,
    disableSurveys: true,
    errorTracking: { autocapture: false },
    before_send: goodPartsBeforeSend,
  };

  it('accepts the gated config', () => {
    expect(assertConsentGated(gated)).toBe(gated);
  });

  it.each([
    ['defaultOptIn', { defaultOptIn: true }],
    ['personProfiles', { personProfiles: 'always' }],
    ['setDefaultPersonProperties', { setDefaultPersonProperties: true }],
    ['preloadFeatureFlags', { preloadFeatureFlags: true }],
    ['disableRemoteFeatureFlags', { disableRemoteFeatureFlags: false }],
    ['disableRemoteConfig', { disableRemoteConfig: false }],
    ['disableSurveys', { disableSurveys: false }],
    ['errorTracking.autocapture', { errorTracking: { autocapture: true } }],
    ['before_send', { before_send: (event: unknown) => event }],
  ])('rejects a config that changes %s', (name, change) => {
    expect(() => assertConsentGated({ ...gated, ...change })).toThrow(name);
  });

  it('rejects options that leave every gate at the SDK default, naming each', () => {
    expect(() => assertConsentGated({})).toThrow(
      /defaultOptIn.*personProfiles.*setDefaultPersonProperties.*preloadFeatureFlags.*disableRemoteFeatureFlags.*disableRemoteConfig.*disableSurveys.*errorTracking.*before_send/,
    );
  });
});
