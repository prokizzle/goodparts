import * as Sentry from '@sentry/react-native';
import type { Breadcrumb, BreadcrumbHint, Integration, Event } from '@sentry/core';
import { isRunningInExpoGo } from 'expo';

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

/** Shared navigation integration — register the container ref from the root layout. */
export const navigationIntegration = Sentry.reactNavigationIntegration({
  enableTimeToInitialDisplay: !isRunningInExpoGo(),
  useFullPathsForNavigationRoutes: true,
});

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

export function beforeBreadcrumb(
  breadcrumb: Breadcrumb,
  _hint?: BreadcrumbHint,
): Breadcrumb | null {
  return filterAppBreadcrumb(breadcrumb);
}

export function buildSentryIntegrations(defaults: Integration[]): Integration[] {
  const withoutBreadcrumbs = defaults.filter((integration) => integration.name !== 'Breadcrumbs');

  return [
    ...withoutBreadcrumbs,
    Sentry.breadcrumbsIntegration({
      console: __DEV__,
      xhr: true,
      sentry: true,
    }),
    navigationIntegration,
    // Mask all text + images in session replay: this is a mental-health journaling
    // app, so replays must never carry the user's private entries, parts, or
    // people to a third party (Sentry). Pair with attachScreenshot:false in init.
    Sentry.mobileReplayIntegration({
      maskAllText: true,
      maskAllImages: true,
    }),
  ];
}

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
