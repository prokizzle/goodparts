import { POSTHOG_SDK_PROPERTY_KEYS, goodPartsBeforeSend } from '../posthogBeforeSend';

/** Roughly what posthog-react-native 4.78 puts on an event before before_send sees it. */
function sdkEvent(event: string, own: Record<string, unknown> = {}) {
  return {
    uuid: '0190f4c2-0000-7000-8000-000000000000',
    event,
    timestamp: new Date('2026-10-02T00:00:00Z'),
    properties: {
      token: 'phc_project',
      distinct_id: 'analytics-1',
      $lib: 'posthog-react-native',
      $lib_version: '4.78.0',
      $process_person_profile: true,
      $geoip_disable: true,
      $os_name: 'iOS',
      $app_version: '1.4.0',
      $device_name: "Nick's iPhone",
      $device_model: 'iPhone16,1',
      $device_manufacturer: 'Apple',
      $app_name: 'GoodParts',
      $app_namespace: 'com.feelingmindful.goodparts',
      $locale: 'en-US',
      $timezone: 'America/Los_Angeles',
      $screen_width: 393,
      $session_id: 'session-1',
      $ip: '203.0.113.7',
      $set: { email: 'a@b.c' },
      $set_once: { first_seen: 'x' },
      ...own,
    },
    $set: { email: 'a@b.c' },
    $set_once: { first_seen: 'x' },
  };
}

describe('goodPartsBeforeSend', () => {
  it('passes null through', () => {
    expect(goodPartsBeforeSend(null)).toBeNull();
  });

  it('drops every event that is not a funnel or an identity event', () => {
    for (const name of ['$screen', '$exception', '$autocapture', 'Application Opened', '$feature_flag_called', 'toString']) {
      expect(goodPartsBeforeSend(sdkEvent(name))).toBeNull();
    }
  });

  it('keeps a funnel event’s own keys and the SDK keys, and nothing else', () => {
    const result = goodPartsBeforeSend(sdkEvent('app_opened', { source: 'cold_start', product_id: 'other' }));
    expect(result?.properties).toEqual({
      token: 'phc_project',
      distinct_id: 'analytics-1',
      $lib: 'posthog-react-native',
      $lib_version: '4.78.0',
      $process_person_profile: true,
      $geoip_disable: true,
      $os_name: 'iOS',
      $app_version: '1.4.0',
      source: 'cold_start',
    });
  });

  it('strips $set, $set_once, $ip and the device fields', () => {
    const result = goodPartsBeforeSend(sdkEvent('purchase_completed', { product_id: 'other', period: 'other' }));
    expect(result?.$set).toBeUndefined();
    expect(result?.$set_once).toBeUndefined();
    for (const key of ['$set', '$set_once', '$ip', '$device_name', '$device_model', '$device_manufacturer', '$app_name', '$app_namespace', '$locale', '$timezone', '$session_id']) {
      expect(result?.properties).not.toHaveProperty(key);
    }
    expect(result?.event).toBe('purchase_completed');
    expect(result?.uuid).toBe('0190f4c2-0000-7000-8000-000000000000');
  });

  it('keeps token and $process_person_profile, which ingest needs', () => {
    expect(POSTHOG_SDK_PROPERTY_KEYS).toEqual(expect.arrayContaining(['token', '$process_person_profile', '$geoip_disable']));
  });

  it('lets $identify through with its anonymous id, and $create_alias with its alias, never person properties', () => {
    const identify = goodPartsBeforeSend(sdkEvent('$identify', { $anon_distinct_id: 'anon-1', alias: 'nope' }));
    expect(identify?.properties).toMatchObject({ $anon_distinct_id: 'anon-1' });
    expect(identify?.properties).not.toHaveProperty('alias');
    expect(identify?.properties).not.toHaveProperty('$set');
    const alias = goodPartsBeforeSend(sdkEvent('$create_alias', { alias: 'analytics-1' }));
    expect(alias?.properties).toMatchObject({ alias: 'analytics-1', distinct_id: 'analytics-1' });
  });

  it('handles an event with no properties', () => {
    expect(goodPartsBeforeSend({ event: 'onboarding_completed' })).toEqual({
      event: 'onboarding_completed',
      properties: {},
      $set: undefined,
      $set_once: undefined,
    });
  });
});
