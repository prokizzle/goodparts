import * as Sentry from '@sentry/react-native';
import type { Breadcrumb, Event } from '@sentry/core';
import { filterAppBreadcrumb, sanitizeBreadcrumbUrl, beforeBreadcrumb, addAppBreadcrumb, buildSentryIntegrations, isDevOnlyNativeModuleError, resolveSentryDsn, shouldReportToSentry } from '../sentry';

jest.mock('@sentry/react-native', () => ({
  addBreadcrumb: jest.fn(),
  reactNavigationIntegration: jest.fn(() => ({ name: 'ReactNavigation' })),
  breadcrumbsIntegration: jest.fn(() => ({ name: 'Breadcrumbs' })),
  mobileReplayIntegration: jest.fn(() => ({ name: 'MobileReplay' })),
  captureException: jest.fn(),
}));

const origDev = (globalThis as any).__DEV__;

describe('sanitizeBreadcrumbUrl', () => {
  it('redacts sensitive query parameters', () => {
    const sanitized = sanitizeBreadcrumbUrl(
      'https://api.example.com/v1/data?token=secret&email=user@test.com&page=2',
    );
    expect(sanitized).toContain('token=%5Bfiltered%5D');
    expect(sanitized).toContain('email=%5Bfiltered%5D');
    expect(sanitized).toContain('page=2');
  });

  it('returns the original string when parsing fails', () => {
    expect(sanitizeBreadcrumbUrl('not-a-url')).toBe('not-a-url');
  });
});

describe('filterAppBreadcrumb', () => {
  it('sanitizes xhr breadcrumbs', () => {
    const breadcrumb: Breadcrumb = {
      category: 'xhr',
      type: 'http',
      data: { url: 'https://example.com?api_key=abc' },
    };
    const filtered = filterAppBreadcrumb(breadcrumb);
    expect(filtered?.data?.url).toContain('api_key=%5Bfiltered%5D');
  });

  it('sanitizes http-type breadcrumbs with non-xhr category', () => {
    const breadcrumb: Breadcrumb = {
      category: 'fetch',
      type: 'http',
      data: { url: 'https://example.com?token=abc' },
    };
    const filtered = filterAppBreadcrumb(breadcrumb);
    expect(filtered?.data?.url).toContain('token=%5Bfiltered%5D');
  });

  it('passes navigation breadcrumbs through unchanged', () => {
    const breadcrumb: Breadcrumb = {
      category: 'navigation',
      message: 'Navigation to /activity/123',
    };
    expect(filterAppBreadcrumb(breadcrumb)).toEqual(breadcrumb);
  });

  it('passes through breadcrumbs with data but no url', () => {
    const breadcrumb: Breadcrumb = {
      category: 'xhr',
      type: 'http',
      data: { statusCode: 200 },
    };
    expect(filterAppBreadcrumb(breadcrumb)).toEqual(breadcrumb);
  });

  it('returns the breadcrumb unchanged when __DEV__ is true', () => {
    const breadcrumb: Breadcrumb = { category: 'console', message: 'Debug log' };
    expect(filterAppBreadcrumb(breadcrumb)).toEqual(breadcrumb);
  });

  it('returns null for console breadcrumbs in production mode', () => {
    (globalThis as any).__DEV__ = false;
    try {
      const breadcrumb: Breadcrumb = { category: 'console', message: 'Debug log' };
      expect(filterAppBreadcrumb(breadcrumb)).toBeNull();
    } finally {
      (globalThis as any).__DEV__ = origDev;
    }
  });
});

describe('beforeBreadcrumb', () => {
  it('delegates to filterAppBreadcrumb for xhr breadcrumbs', () => {
    const breadcrumb: Breadcrumb = {
      category: 'xhr',
      type: 'http',
      data: { url: 'https://example.com?token=secret' },
    };
    const result = beforeBreadcrumb(breadcrumb);
    expect(result?.data?.url).toContain('token=%5Bfiltered%5D');
  });

  it('passes non-xhr breadcrumbs through unchanged', () => {
    const breadcrumb: Breadcrumb = {
      category: 'navigation',
      message: 'Navigation to /activity/123',
    };
    expect(beforeBreadcrumb(breadcrumb)).toEqual(breadcrumb);
  });
});

describe('addAppBreadcrumb', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('calls Sentry.addBreadcrumb with structured data', () => {
    addAppBreadcrumb('auth', 'Firebase auth ready', { uid: 'abc123' });
    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith({
      category: 'auth',
      message: 'Firebase auth ready',
      level: 'info',
      data: { uid: 'abc123' },
    });
  });

  it('defaults level to info when omitted', () => {
    addAppBreadcrumb('recording', 'Recording started');
    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith({
      category: 'recording',
      message: 'Recording started',
      level: 'info',
      data: undefined,
    });
  });

  it('passes warning level through', () => {
    addAppBreadcrumb('auth', 'Auth bootstrap failed', undefined, 'warning');
    expect(Sentry.addBreadcrumb).toHaveBeenCalledWith({
      category: 'auth',
      message: 'Auth bootstrap failed',
      level: 'warning',
      data: undefined,
    });
  });
});

describe('buildSentryIntegrations', () => {
  it('filters out default Breadcrumbs and adds custom integrations', () => {
    const defaults = [
      { name: 'Breadcrumbs' },
      { name: 'SomeOtherIntegration' },
    ];
    const result = buildSentryIntegrations(defaults);
    // The original Breadcrumbs (index 0) is removed; a new one is added back.
    // Verify the default was stripped: no two Breadcrumbs entries remain.
    expect(result.filter((i) => i.name === 'Breadcrumbs')).toHaveLength(1);
    // Original non-Breadcrumbs integration is kept
    expect(result.some((i) => i.name === 'SomeOtherIntegration')).toBe(true);
    // Custom ReactNavigation integration is added
    expect(result.some((i) => i.name === 'ReactNavigation')).toBe(true);
    // Custom MobileReplay integration is added
    expect(result.some((i) => i.name === 'MobileReplay')).toBe(true);
  });

  it('keeps integrations that are not Breadcrumbs', () => {
    const defaults = [
      { name: 'Dedupe' },
      { name: 'FunctionToString' },
    ];
    const result = buildSentryIntegrations(defaults);
    expect(result.some((i) => i.name === 'Dedupe')).toBe(true);
    expect(result.some((i) => i.name === 'FunctionToString')).toBe(true);
  });
});

describe('isDevOnlyNativeModuleError', () => {
  const eventWith = (value: unknown): Event =>
    ({ exception: { values: [{ value } as never] } }) as Event;

  it('matches a missing Expo native module (GOODPARTS-IOS-P)', () => {
    expect(
      isDevOnlyNativeModuleError(eventWith("Cannot find native module 'ExpoNetwork'")),
    ).toBe(true);
  });

  it('matches a missing TurboModule (GOODPARTS-IOS-T), case-insensitively', () => {
    expect(
      isDevOnlyNativeModuleError(
        eventWith(
          "Invariant Violation: TurboModuleRegistry.getEnforcing(...): 'RNGoogleSignin' could not be found. Verify that a module by this name is registered in the native binary.",
        ),
      ),
    ).toBe(true);
  });

  it('scans every exception value, not just the first', () => {
    const event = {
      exception: { values: [{ value: 'Some wrapper' }, { value: 'Cannot find native module X' }] },
    } as Event;
    expect(isDevOnlyNativeModuleError(event)).toBe(true);
  });

  it('returns false for an unrelated error', () => {
    expect(isDevOnlyNativeModuleError(eventWith('TypeError: undefined is not a function'))).toBe(
      false,
    );
  });

  it('returns false when the event has no exception values', () => {
    expect(isDevOnlyNativeModuleError({} as Event)).toBe(false);
    expect(isDevOnlyNativeModuleError({ exception: {} } as Event)).toBe(false);
  });

  it('returns false for a non-string exception value', () => {
    expect(isDevOnlyNativeModuleError(eventWith(undefined))).toBe(false);
    expect(isDevOnlyNativeModuleError(eventWith(42))).toBe(false);
  });
});

describe('resolveSentryDsn', () => {
  const IOS_DSN = 'https://aaa@o1.ingest.sentry.io/1';
  const ANDROID_DSN = 'https://bbb@o1.ingest.sentry.io/2';

  it('prefers the Android DSN on Android (GOO-498)', () => {
    expect(resolveSentryDsn('android', { shared: IOS_DSN, android: ANDROID_DSN })).toBe(
      ANDROID_DSN,
    );
  });

  // The fallback is what makes this shippable before the EAS variable exists: an Android
  // build with nothing configured reports to goodparts-ios exactly as it does today,
  // rather than resolving to nothing and silently disabling Sentry (decision 010).
  it('falls back to the shared DSN on Android when the Android one is unset', () => {
    expect(resolveSentryDsn('android', { shared: IOS_DSN })).toBe(IOS_DSN);
    expect(resolveSentryDsn('android', { shared: IOS_DSN, android: undefined })).toBe(IOS_DSN);
  });

  it('ignores the Android DSN on every other platform', () => {
    expect(resolveSentryDsn('ios', { shared: IOS_DSN, android: ANDROID_DSN })).toBe(IOS_DSN);
  });

  it('returns undefined when nothing is configured, so init stays a no-op', () => {
    expect(resolveSentryDsn('ios', {})).toBeUndefined();
    expect(resolveSentryDsn('android', {})).toBeUndefined();
    expect(resolveSentryDsn('android', { shared: '   ', android: '\n' })).toBeUndefined();
  });

  it('treats a whitespace-only Android DSN as absent and uses the shared one', () => {
    expect(resolveSentryDsn('android', { shared: IOS_DSN, android: '  ' })).toBe(IOS_DSN);
  });

  // A trailing newline off a dashboard paste produces a DSN the SDK rejects at connect
  // time; assert-production-env.mjs fails the publish over it, so trimming only removes a
  // way for it to reach the SDK in a local run.
  it('trims surrounding whitespace rather than passing it to the SDK', () => {
    expect(resolveSentryDsn('ios', { shared: ` ${IOS_DSN}\n` })).toBe(IOS_DSN);
    expect(resolveSentryDsn('android', { android: `\t${ANDROID_DSN} ` })).toBe(ANDROID_DSN);
  });
});

describe('shouldReportToSentry', () => {
  it('reports from a production build', () => {
    expect(shouldReportToSentry(false)).toBe(true);
  });

  // The failure this rule exists for: the store-capture simulator run (GOO-692) carried a
  // DSN, so fifteen unsigned-simulator keychain errors landed in the production project and
  // auto-filed three P1 issues against two simulator device IDs.
  it('stays silent in a development build even when a DSN is present', () => {
    expect(shouldReportToSentry(true)).toBe(false);
  });

  it('reports from a development build only when explicitly opted in', () => {
    expect(shouldReportToSentry(true, '1')).toBe(true);
    expect(shouldReportToSentry(true, 'true')).toBe(true);
    expect(shouldReportToSentry(true, ' 1 ')).toBe(true);
  });

  it('treats anything other than an opt-in value as absent', () => {
    expect(shouldReportToSentry(true, '')).toBe(false);
    expect(shouldReportToSentry(true, '0')).toBe(false);
    expect(shouldReportToSentry(true, 'false')).toBe(false);
    expect(shouldReportToSentry(true, 'yes')).toBe(false);
    expect(shouldReportToSentry(true, undefined)).toBe(false);
  });

  // The opt-in is a development affordance and must never be able to silence production.
  it('ignores the opt-in in a production build', () => {
    expect(shouldReportToSentry(false, '0')).toBe(true);
    expect(shouldReportToSentry(false, 'false')).toBe(true);
  });
});
