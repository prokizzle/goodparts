import * as Sentry from '@sentry/react-native';
import type { Breadcrumb, Event } from '@sentry/core';
import { filterAppBreadcrumb, sanitizeBreadcrumbUrl, beforeBreadcrumb, beforeSendEvent, beforeSendTransactionEvent, addAppBreadcrumb, buildSentryIntegrations, isDevOnlyNativeModuleError, resolveSentryDsn, shouldReportToSentry, SENTRY_SAMPLE_RATES } from '../sentry';
import { FILTERED } from '../sentryScrub';
import { bindSentryUser } from '../sentryUser';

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
    // The app's own sanitizer masks it first; the scrubber's URL pass then masks it again (GOO-877).
    expect(result?.data?.url).toBe('https://example.com/?token=[Filtered]');
  });

  it('passes non-xhr breadcrumbs through unchanged', () => {
    const breadcrumb: Breadcrumb = {
      category: 'navigation',
      message: 'Navigation to /activity/123',
    };
    expect(beforeBreadcrumb(breadcrumb)).toEqual(breadcrumb);
  });

  it('parameterises a UUID in a navigation breadcrumb (GOO-891)', () => {
    // The navigation integration records "Navigation to <route>" with from/to; an error later
    // carries these breadcrumbs, so they need the same backstop as the transaction name.
    const id = '3f2b8c1e-9a4d-4e7f-b1c2-0d9e8f7a6b5c';
    const breadcrumb: Breadcrumb = {
      category: 'navigation',
      type: 'navigation',
      message: `Navigation to __root/entry/${id}`,
      data: { from: `part/${id}`, to: `__root/entry/${id}`, count: 2 },
    };

    expect(beforeBreadcrumb(breadcrumb)).toEqual({
      category: 'navigation',
      type: 'navigation',
      message: 'Navigation to __root/entry/[id]',
      data: { from: 'part/[id]', to: '__root/entry/[id]', count: 2 },
    });
  });

  it('keeps a navigation breadcrumb that names only route patterns as it came', () => {
    const breadcrumb: Breadcrumb = {
      category: 'navigation',
      message: 'Navigation to __root/settings/part/[id]',
      data: { from: '__root/(tabs)', to: '__root/settings/part/[id]' },
    };

    expect(beforeBreadcrumb(breadcrumb)).toBe(breadcrumb);
  });

  it('parameterises a navigation breadcrumb with no message or data', () => {
    const breadcrumb: Breadcrumb = { category: 'navigation' };

    expect(beforeBreadcrumb(breadcrumb)).toBe(breadcrumb);
  });

  it('scrubs content from a breadcrumb it keeps (GOO-865)', () => {
    const breadcrumb: Breadcrumb = {
      category: 'sentry.exception',
      message: 'insert failed [code=23502 details=Failing row contains (my private words)]',
      data: { flow: 'submit', transcript: 'my private words' },
    };

    expect(beforeBreadcrumb(breadcrumb)).toEqual({
      category: 'sentry.exception',
      message: `insert failed [code=23502] [details ${FILTERED}]`,
      data: { flow: 'submit', transcript: FILTERED },
    });
  });

  it('drops a breadcrumb it cannot scrub instead of throwing (GOO-865)', () => {
    const data = {
      get boom(): string {
        throw new Error('getter');
      },
    };
    const hostile = new Proxy(data, {
      ownKeys() {
        throw new Error('trap');
      },
    });

    expect(() => beforeBreadcrumb({ category: 'app', data: hostile })).not.toThrow();
    expect(beforeBreadcrumb({ category: 'app', data: hostile })).toBeNull();
    expect(beforeBreadcrumb({ category: 'app', data })).toEqual({ category: 'app', data: { boom: FILTERED } });
  });

  it('still drops what filterAppBreadcrumb drops', () => {
    const scope = globalThis as { __DEV__?: boolean };
    scope.__DEV__ = false;
    expect(beforeBreadcrumb({ category: 'console', message: 'hello' })).toBeNull();
    scope.__DEV__ = origDev;
  });
});

describe('beforeSendEvent (GOO-865)', () => {
  // GOO-1112: alert rules match the Test Lab tags, so the content scrub must keep them.
  it('keeps the Test Lab tags', () => {
    const tags = { test_lab: 'true', test_lab_signal: 'prelaunch_build' };
    expect(beforeSendEvent({ tags }, false)?.tags).toEqual(tags);
  });

  const event: Event = {
    exception: { values: [{ type: 'Error', value: 'save failed [code=23514 details=my private words]' }] },
    extra: { details: 'my private words', hint: 'a hint', code: '23514' },
  };

  it('scrubs a production event before it is sent', () => {
    expect(beforeSendEvent(event, false)).toEqual({
      exception: { values: [{ type: 'Error', value: `save failed [code=23514] [details ${FILTERED}]` }] },
      extra: { details: FILTERED, hint: FILTERED, code: '23514' },
    });
  });

  it('drops a development event unless reporting was opted into', () => {
    expect(beforeSendEvent(event, true)).toBeNull();
    expect(beforeSendEvent(event, true, '1')?.extra).toEqual({
      details: FILTERED,
      hint: FILTERED,
      code: '23514',
    });
  });
});

describe('beforeSendEvent when scrubbing fails (GOO-865)', () => {
  it('sends a fail-closed event instead of throwing or losing the error', () => {
    const hostile = new Proxy({}, {
      ownKeys() {
        throw new Error('trap');
      },
    });
    const event: Event = {
      event_id: 'abc',
      level: 'error',
      message: 'my private words',
      exception: {
        values: [
          {
            type: 'TypeError',
            value: 'my private words',
            stacktrace: { frames: [{ function: 'save' }] },
            mechanism: { type: 'generic', handled: true, data: { note: 'my private words' } },
          },
        ],
      },
      extra: { hostile },
    };

    const sent = beforeSendEvent(event, false);

    expect(sent).toEqual({
      event_id: 'abc',
      level: 'error',
      message: FILTERED,
      exception: {
        values: [
          {
            type: 'TypeError',
            value: FILTERED,
            stacktrace: { frames: [{ function: 'save' }] },
            mechanism: { type: 'generic', handled: true },
          },
        ],
      },
    });
  });

  it('drops the event only when even the fail-closed copy cannot be built', () => {
    const exception = new Proxy(
      {},
      {
        get() {
          throw new Error('trap');
        },
      },
    );
    const event = { exception, extra: new Proxy({}, { ownKeys: () => { throw new Error('x'); } }) } as Event;

    expect(beforeSendEvent(event, false)).toBeNull();
  });

  it('keeps an event without exceptions or a message fail-closed too', () => {
    const event: Event = { event_id: 'e', extra: new Proxy({}, { ownKeys: () => { throw new Error('x'); } }) };

    expect(beforeSendEvent(event, false)).toEqual({ event_id: 'e' });
  });
});

describe('beforeSendTransactionEvent (GOO-865)', () => {
  it('scrubs a transaction, which beforeSend never sees', () => {
    const transaction: Event = {
      type: 'transaction',
      transaction: '/entries/[id]',
      extra: { note: 'my private words' },
      tags: { flow: 'submit', note: 'my private words' },
      contexts: { trace: { trace_id: 't', span_id: 's', data: { summary: 'my private words' } } },
    };

    expect(beforeSendTransactionEvent(transaction)).toEqual({
      type: 'transaction',
      transaction: '/entries/[id]',
      extra: { note: FILTERED },
      tags: { flow: 'submit', note: FILTERED },
      contexts: { trace: { trace_id: 't', span_id: 's', data: { summary: FILTERED } } },
    });
  });

  it('sanitizes the span URLs and data of a transaction (GOO-877)', () => {
    const transaction: Event = {
      type: 'transaction',
      spans: [
        {
          span_id: 's',
          trace_id: 't',
          start_timestamp: 1,
          description: 'GET https://h.co/rest/v1/x?user_id=eq.1&select=id',
          data: { 'http.url': 'https://h.co/a?token=t&page=1', 'http.query': '?apikey=k', email: 'me@example.com' },
        },
      ],
    };

    expect(beforeSendTransactionEvent(transaction)?.spans).toEqual([
      {
        span_id: 's',
        trace_id: 't',
        start_timestamp: 1,
        description: `GET https://h.co/rest/v1/x?user_id=${FILTERED}&select=id`,
        data: { 'http.url': `https://h.co/a?token=${FILTERED}&page=1`, 'http.query': `?apikey=${FILTERED}`, email: FILTERED },
      },
    ]);
  });

  it('sends a transaction with no content as it came', () => {
    const transaction: Event = { type: 'transaction', transaction: '/home' };

    expect(beforeSendTransactionEvent(transaction)).toBe(transaction);
  });
});

describe('beforeSendTransactionEvent route names (GOO-891)', () => {
  const UUID_A = '3f2b8c1e-9a4d-4e7f-b1c2-0d9e8f7a6b5c';
  const UUID_B = 'A1B2C3D4-E5F6-4789-ABCD-EF0123456789';

  it('replaces a UUID in the transaction name with [id]', () => {
    const transaction: Event = { type: 'transaction', transaction: `__root/entry/${UUID_A}` };

    expect(beforeSendTransactionEvent(transaction)?.transaction).toBe('__root/entry/[id]');
  });

  it('parameterises every UUID in the route attributes on the trace context', () => {
    const transaction: Event = {
      type: 'transaction',
      transaction: '__root/part',
      contexts: {
        trace: {
          trace_id: 't',
          span_id: 's',
          data: { 'route.name': `part/${UUID_B}`, 'previous_route.name': `entry/${UUID_A}/${UUID_B}`, 'route.has_been_seen': false },
        },
      },
    };

    expect(beforeSendTransactionEvent(transaction)?.contexts?.trace?.data).toEqual({
      'route.name': 'part/[id]',
      'previous_route.name': 'entry/[id]/[id]',
      'route.has_been_seen': false,
    });
  });

  it('keeps a trace context whose route attributes hold no UUID', () => {
    const trace = { trace_id: 't', span_id: 's', data: { 'route.name': 'entry/[id]', 'route.key': 7 } };
    const transaction: Event = { type: 'transaction', transaction: `entry/${UUID_A}`, contexts: { trace } };

    const sent = beforeSendTransactionEvent(transaction);
    expect(sent?.transaction).toBe('entry/[id]');
    expect(sent?.contexts?.trace).toBe(trace);
  });

  it('parameterises the route attributes of a transaction that has no name', () => {
    const transaction: Event = {
      type: 'transaction',
      contexts: { trace: { trace_id: 't', span_id: 's', data: { 'route.name': `visit/${UUID_A}` } } },
    };

    const sent = beforeSendTransactionEvent(transaction);
    expect(sent?.transaction).toBeUndefined();
    expect(sent?.contexts?.trace?.data).toEqual({ 'route.name': 'visit/[id]' });
  });

  it('parameterises the route an error event was captured on, too', () => {
    // An error carries the active route as its transaction and on its trace context.
    const error: Event = {
      transaction: `__root/entry/${UUID_A}`,
      contexts: { trace: { trace_id: 't', span_id: 's', data: { 'route.name': `entry/${UUID_A}` } } },
    };

    const sent = beforeSendEvent(error, false);
    expect(sent?.transaction).toBe('__root/entry/[id]');
    expect(sent?.contexts?.trace?.data).toEqual({ 'route.name': 'entry/[id]' });
  });

  it('still drops an error from a development build before naming anything', () => {
    expect(beforeSendEvent({ transaction: `entry/${UUID_A}` }, true)).toBeNull();
  });

  it('leaves the route patterns the navigation integration sends as they are', () => {
    // What goodparts-ios actually receives: navigator route names, which expo-router takes from
    // the file names, so a dynamic segment is already written as [id].
    const transaction: Event = {
      type: 'transaction',
      transaction: '__root/settings/part/[id]',
      contexts: { trace: { trace_id: 't', span_id: 's', data: { 'route.name': '__root/settings/part/[id]' } } },
    };

    expect(beforeSendTransactionEvent(transaction)).toBe(transaction);
  });
});

describe('SENTRY_SAMPLE_RATES (GOO-865)', () => {
  it('turns session replay off in both modes', () => {
    expect(SENTRY_SAMPLE_RATES.replaysSessionSampleRate).toBe(0);
    expect(SENTRY_SAMPLE_RATES.replaysOnErrorSampleRate).toBe(0);
  });

  it('samples traces and profiles at no more than 5%', () => {
    expect(SENTRY_SAMPLE_RATES.tracesSampleRate).toBeGreaterThan(0);
    expect(SENTRY_SAMPLE_RATES.tracesSampleRate).toBeLessThanOrEqual(0.05);
    expect(SENTRY_SAMPLE_RATES.profilesSampleRate).toBeLessThanOrEqual(0.05);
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
    // Session replay is not registered at all (GOO-865): a replay of a journaling app is a
    // recording of the user's private writing, however well masked.
    expect(result.some((i) => i.name === 'MobileReplay')).toBe(false);
    expect(Sentry.mobileReplayIntegration).not.toHaveBeenCalled();
  });

  it('filters out the MobileReplay the SDK adds whenever a replay rate is a number (GOO-865)', () => {
    // @sentry/react-native 7.11 getDefaultIntegrations pushes mobileReplayIntegration() when
    // either replay rate option is a number, and SENTRY_SAMPLE_RATES sets both to 0.
    const result = buildSentryIntegrations([{ name: 'MobileReplay' }, { name: 'Dedupe' }]);

    expect(result.some((i) => i.name === 'MobileReplay')).toBe(false);
    expect(result.some((i) => i.name === 'Dedupe')).toBe(true);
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

describe('the Sentry user on sent events (GOO-1016)', () => {
  // Synthetic ids only (GOO-943).
  const UID = '0c0c0c0c-3333-4333-8333-cccccccccccc';
  const APP_ID = 'gp-' + 'c'.repeat(32);
  let unbind: () => void = () => undefined;

  async function signIn(): Promise<void> {
    const state = { uid: UID };
    unbind = bindSentryUser({
      store: { getState: () => state, subscribe: () => () => undefined },
      setUser: jest.fn(),
      resolveId: async () => APP_ID,
    });
    await Promise.resolve();
    await Promise.resolve();
  }

  afterEach(() => {
    unbind();
    // Leave no current id behind for other suites.
    bindSentryUser({
      store: { getState: () => ({ uid: null }), subscribe: () => () => undefined },
      setUser: jest.fn(),
      resolveId: async () => APP_ID,
    })();
  });

  it('keeps only the app-scoped id on an error event', async () => {
    await signIn();
    const sent = beforeSendEvent({ user: { id: APP_ID, ip_address: '192.0.2.1' } }, false);
    expect(sent?.user).toEqual({ id: APP_ID });
  });

  it('drops a raw uid that reached user.id on an error event', async () => {
    await signIn();
    const sent = beforeSendEvent({ event_id: 'e', user: { id: UID, email: 'synthetic@example.com' } }, false);
    expect(sent).toEqual({ event_id: 'e' });
  });

  it('drops any user on a transaction when signed out', () => {
    expect(beforeSendTransactionEvent({ type: 'transaction', user: { id: UID } })).toEqual({ type: 'transaction' });
  });
});
