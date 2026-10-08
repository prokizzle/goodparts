import * as Sentry from '@sentry/react-native';
import type { Breadcrumb, BreadcrumbHint, Integration, Event } from '@sentry/core';
import type { PlatformOSType } from 'react-native';
import { isRunningInExpoGo } from 'expo';
import { scrubBreadcrumbSafely, scrubEventSafely } from './sentryScrub';
import { currentSentryUserId, scrubEventUser } from './sentryUser';

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'api_key',
  'apikey',
  'key',
  'password',
  'secret',
  'email',
  'auth',
  'authorization',
]);

/**
 * Shared navigation integration — register the container ref from the root layout.
 *
 * `useFullPathsForNavigationRoutes` names a navigation transaction by the chain of navigator
 * route NAMES (`__root/settings/part/[id]`), never by params or a URL: expo-router takes each
 * route name from its file, so a dynamic segment arrives already written as `[id]` (checked
 * against goodparts-ios transactions, GOO-891). `beforeSendTransactionEvent` still
 * parameterises any UUID that reaches a route name. `useDispatchedActionData` stays off: it
 * would copy the dispatched action, params included, onto the transaction.
 */
export const navigationIntegration = Sentry.reactNavigationIntegration({
  enableTimeToInitialDisplay: !isRunningInExpoGo(),
  useFullPathsForNavigationRoutes: true,
});

/**
 * The DSN to report under, per platform (GOO-498).
 *
 * `@sentry/react-native` attributes an event to whichever project the DSN names, so a single
 * shared DSN filed Android crashes under `goodparts-ios` with GOODPARTS-IOS-* ids, where they
 * read as iOS regressions. The split has to happen in code: EAS environment variables are
 * scoped to development/preview/production and never to a platform, so one build profile
 * cannot carry two DSNs.
 *
 * Android prefers its own DSN and falls back to the shared one. That makes the change
 * non-breaking in both directions — until EXPO_PUBLIC_SENTRY_DSN_ANDROID is set, every
 * platform reports exactly where it does today. The fallback is the point rather than a
 * convenience: Sentry is disabled without a DSN (decision 010), so a platform that resolved
 * to nothing would go silent instead of failing loudly, and silently losing crash reporting
 * is worse than reporting to the wrong project.
 *
 * A whitespace-only value counts as absent, and a value with stray whitespace is trimmed —
 * deciding that a paste is broken is not this function's job. `assert-production-env.mjs`
 * rejects whitespace on both names (its OPTIONAL list), but only the shared DSN is REQUIRED
 * there: an unset Android DSN is a working fallback, not a broken build.
 *
 * `platform` is typed as `PlatformOSType` rather than `string`, matching
 * resolveRevenueCatApiKey's narrow union: the only branch here is Android against everything
 * else, so a mistyped literal (`'Android'`) would quietly resolve the wrong project instead
 * of failing to compile.
 */
export function resolveSentryDsn(
  platform: PlatformOSType,
  env: { shared?: string; android?: string },
): string | undefined {
  const candidates = platform === 'android' ? [env.android, env.shared] : [env.shared];

  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      return candidate.trim();
    }
  }

  return undefined;
}

export function sanitizeBreadcrumbUrl(url: string): string {
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        parsed.searchParams.set(key, '[filtered]');
      }
    }
    return parsed.toString();
  } catch {
    return url;
  }
}

/** App-specific breadcrumb filter; Sentry chains this before its dev-server / DSN filters. */
export function filterAppBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  if (breadcrumb.category === 'console' && !__DEV__) {
    return null;
  }

  const url = breadcrumb.data?.url;
  if (typeof url === 'string' && (breadcrumb.category === 'xhr' || breadcrumb.type === 'http')) {
    return {
      ...breadcrumb,
      data: { ...breadcrumb.data, url: sanitizeBreadcrumbUrl(url) },
    };
  }

  return breadcrumb;
}

/**
 * Breadcrumbs pass the app filter and then the content scrubber (GOO-865). The SDK's own
 * `sentry.exception` breadcrumb repeats each captured exception's value, so it has to be
 * scrubbed here as well as in `beforeSend`. The SDK does not catch a throw from this hook, so
 * the scrub cannot throw: a breadcrumb it cannot scrub is dropped.
 */
export function beforeBreadcrumb(
  breadcrumb: Breadcrumb,
  _hint?: BreadcrumbHint,
): Breadcrumb | null {
  const kept = filterAppBreadcrumb(breadcrumb);
  const scrubbed = kept && scrubBreadcrumbSafely(kept);
  return scrubbed && parameterizeNavigationBreadcrumb(scrubbed);
}

/** The breadcrumb data fields the navigation integration fills with a route name. */
const NAVIGATION_BREADCRUMB_FIELDS = ['from', 'to'] as const;

/**
 * A navigation breadcrumb ("Navigation to <route>", with `from` and `to`) with UUIDs
 * parameterised (GOO-891): the same backstop as a transaction's name, since an error carries the
 * breadcrumbs of the routes before it. Same reference when there was nothing to change.
 */
function parameterizeNavigationBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb {
  if (breadcrumb.category !== 'navigation') return breadcrumb;
  const { message, data } = breadcrumb;
  const parameterizedMessage = typeof message === 'string' ? parameterizeRouteName(message) : message;
  const parameterizedData = data && parameterizeStringFields(data, NAVIGATION_BREADCRUMB_FIELDS);
  if (parameterizedMessage === message && parameterizedData === data) return breadcrumb;
  return { ...breadcrumb, message: parameterizedMessage, data: parameterizedData };
}

/**
 * Default integrations this app replaces or refuses. `Breadcrumbs` is re-added below with its own
 * options. `MobileReplay` is refused (GOO-865): the SDK adds it to the defaults whenever either
 * replay rate option is a number, 0 included, so SENTRY_SAMPLE_RATES pinning both to 0 does not
 * keep it out. The zero rates are the second safeguard, and they still reach the native side.
 */
const REMOVED_DEFAULT_INTEGRATIONS: ReadonlySet<string> = new Set(['Breadcrumbs', 'MobileReplay']);

export function buildSentryIntegrations(defaults: Integration[]): Integration[] {
  const kept = defaults.filter((integration) => !REMOVED_DEFAULT_INTEGRATIONS.has(integration.name));

  return [
    ...kept,
    Sentry.breadcrumbsIntegration({
      console: __DEV__,
      xhr: true,
      sentry: true,
    }),
    navigationIntegration,
    // No mobileReplayIntegration (GOO-865). It used to be registered here with masking but no
    // sample rates, so whether it recorded was left to the SDK's defaults. A replay of this app
    // is a recording of someone's private writing, masked or not. The SDK's own copy is filtered
    // out of the defaults above; SENTRY_SAMPLE_RATES pins both replay rates to 0 as well.
  ];
}

/**
 * Sampling for `Sentry.init` (GOO-865, GOO-666 finding E5).
 *
 * Replay is off in both modes. Traces and profiles were sampled at 1.0, which sent a trace of
 * every navigation and request of every session. 5% still shows performance trends once there
 * are users, and a trace carries route names and URLs with ids, never content. Profiles are
 * sampled relative to traces, so 0.05 of 0.05 profiles one session in four hundred: profiles
 * are stack samples, rarely needed, and the cheapest thing to give up.
 */
export const SENTRY_SAMPLE_RATES = {
  tracesSampleRate: 0.05,
  profilesSampleRate: 0.05,
  replaysSessionSampleRate: 0,
  replaysOnErrorSampleRate: 0,
} as const;

// Signatures of a "native module missing from the binary" crash. These come from a
// STALE DEV BUILD (JS ahead of the native binary — a package added without a fresh
// dev/prod build) and never happen in a self-consistent production build, so
// `beforeSend` drops them in `__DEV__` ONLY. A production OTA that ships JS
// referencing a native module absent from the installed binary still reports.
const DEV_ONLY_NATIVE_MODULE_SIGNATURES = [
  'cannot find native module', // e.g. "Cannot find native module 'ExpoNetwork'" (IOS-P)
  'turbomoduleregistry.getenforcing', // RNGoogleSignin TurboModule (IOS-T)
  'verify that a module by this name is registered', // TurboModule not-registered tail
];

/**
 * True when a Sentry event is a stale-dev-build "native module missing" crash
 * (GOODPARTS-IOS-P / -T). Pure over the event shape so `beforeSend` can drop it in
 * `__DEV__` without leaking dev-workflow noise into production Sentry.
 */
export function isDevOnlyNativeModuleError(event: Event): boolean {
  const values = event.exception?.values;
  if (!values) return false;
  return values.some((entry) => {
    const message = typeof entry?.value === 'string' ? entry.value.toLowerCase() : '';
    return DEV_ONLY_NATIVE_MODULE_SIGNATURES.some((signature) => message.includes(signature));
  });
}

/**
 * The opt-in that lets a development build report anyway, for the one case that needs it:
 * verifying the Sentry wiring itself. Deliberately an env var rather than an edit to the
 * rule below, so proving a change works does not mean deleting the guard and forgetting to
 * put it back.
 */
export const SENTRY_DEV_OPT_IN_VALUES = ['1', 'true'];

/**
 * Whether this build may send events to Sentry at all (GOO-692).
 *
 * `environment: __DEV__ ? 'development' : 'production'` TAGS the environment; it does not
 * suppress it. Any dev or simulator build carrying a DSN reports into the same project as
 * shipped installs, and the store-capture simulator run proved what that costs: fifteen
 * events from an unsigned build whose keychain has no entitlement, filed against two
 * simulator device IDs, auto-raised as three P1 issues (GOO-689/690/691) and marked
 * escalating. Nothing there could happen to a signed device build.
 *
 * This supersedes the two narrower `__DEV__` drops `beforeSend` used to carry — a Jest-only
 * guard and `isDevOnlyNativeModuleError` — both of which were this rule applied to one
 * symptom each. `isDevOnlyNativeModuleError` stays exported: it describes a class of event,
 * and that classification is still worth naming and testing even though no caller drops on
 * it any more.
 *
 * The opt-in cannot silence production: `isDev` decides first, and a production build
 * reports whatever the variable says.
 */
export function shouldReportToSentry(isDev: boolean, devOptIn?: string): boolean {
  if (!isDev) return true;
  return SENTRY_DEV_OPT_IN_VALUES.includes((devOptIn ?? '').trim());
}

/**
 * The app's `beforeSend`: drop what `shouldReportToSentry` rules out, and scrub content from the
 * rest (GOO-865). Native crashes are sent by the native SDK and never pass through here; the
 * project's server-side scrubbers cover those. Never throws: an event that cannot be scrubbed is
 * cut down to its type and stack rather than sent as it is or lost. `user` is kept only as the
 * current app-scoped id (GOO-1016, sentryUser.ts), so a uid that leaks into it is dropped.
 */
export function beforeSendEvent<E extends Event>(event: E, isDev: boolean, devOptIn?: string): E | null {
  if (!shouldReportToSentry(isDev, devOptIn)) return null;
  const scrubbed = scrubEventSafely(event);
  return scrubbed && scrubEventUser(parameterizeRouteNames(scrubbed), currentSentryUserId());
}

/**
 * The app's `beforeSendTransaction` (GOO-865). Transactions skip `beforeSend`, so without this a
 * sampled trace would carry the scope's extra, tags and contexts unscrubbed.
 */
export function beforeSendTransactionEvent<E extends Event>(event: E): E | null {
  const scrubbed = scrubEventSafely(event);
  return scrubbed && scrubEventUser(parameterizeRouteNames(scrubbed), currentSentryUserId());
}

const UUID_PATTERN = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** The trace-context attributes the navigation integration fills with a route name. */
const ROUTE_NAME_ATTRIBUTES = ['route.name', 'previous_route.name'] as const;

/** A route name with every UUID (an entry, part or user id) written as `[id]`. */
export function parameterizeRouteName(name: string): string {
  return name.replace(UUID_PATTERN, '[id]');
}

/**
 * An event's transaction name and route attributes with UUIDs parameterised (GOO-891). Applied
 * to transactions and to errors, which carry the active route the same way.
 *
 * The shared scrubber leaves `transaction` alone because it is a route pattern or a code, and the
 * navigation integration does send patterns. This is the backstop for the day a route name
 * carries an id: a UUID there would identify one entry or part in every sampled trace. App-only,
 * because only the app names transactions after screens, so the four scrubber copies stay as
 * they are. Returns the same event when there was nothing to change.
 */
function parameterizeRouteNames<E extends Event>(event: E): E {
  const name = event.transaction;
  const transaction = typeof name === 'string' ? parameterizeRouteName(name) : name;
  const trace = event.contexts?.trace;
  const data = trace?.data;
  const routeData = data && parameterizeStringFields(data, ROUTE_NAME_ATTRIBUTES);
  if (transaction === name && routeData === data) return event;

  return {
    ...event,
    transaction,
    ...(trace && routeData !== data ? { contexts: { ...event.contexts, trace: { ...trace, data: routeData } } } : {}),
  };
}

/** `data` with each listed string field's UUIDs parameterised; same reference if none changed. */
function parameterizeStringFields(
  data: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const changed = keys.filter((key) => {
    const value = data[key];
    return typeof value === 'string' && parameterizeRouteName(value) !== value;
  });
  if (changed.length === 0) return data;
  return {
    ...data,
    ...Object.fromEntries(changed.map((key) => [key, parameterizeRouteName(data[key] as string)])),
  };
}

export type AppBreadcrumbLevel = 'debug' | 'info' | 'warning' | 'error';

export function addAppBreadcrumb(
  category: string,
  message: string,
  data?: Record<string, string | number | boolean>,
  level: AppBreadcrumbLevel = 'info',
): void {
  Sentry.addBreadcrumb({
    category,
    message,
    level,
    data,
  });
}
