import * as Sentry from '@sentry/react-native';
import type { Breadcrumb, BreadcrumbHint, Integration, Event } from '@sentry/core';
import type { PlatformOSType } from 'react-native';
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
