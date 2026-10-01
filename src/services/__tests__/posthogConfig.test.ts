import {
  assertGeoipDisabled,
  assertReplayDisabled,
  buildGoodPartsPostHogOptions,
  resolvePostHogBootstrap,
} from '../posthogConfig';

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
    expect(buildGoodPartsPostHogOptions('https://eu.i.posthog.com')).toEqual({
      host: 'https://eu.i.posthog.com',
      enableSessionReplay: false,
      captureAppLifecycleEvents: false,
      disableGeoip: true,
    });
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
      options: {
        host: 'https://us.i.posthog.com',
        enableSessionReplay: false,
        captureAppLifecycleEvents: false,
        disableGeoip: true,
      },
    });
  });
});
