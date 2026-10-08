# 010 — Sentry for error monitoring, with privacy-first defaults

## Context

The app records, transcribes, and analyses journal entries about the user's
inner life. It runs on devices we cannot attach a debugger to, over a native
module (`whisper.rn`), a backend RPC surface, and an OTA update channel — three
places where a failure can be silent and unreproducible locally.

That argues for remote error reporting. It argues just as strongly against the
defaults most error reporters ship with: screenshots on crash, unmasked session
replay, console breadcrumbs, and full request URLs would each send the user's
private writing, or credentials, to a third party. The content this app handles
is the content that must never leave it.

## Decision

`@sentry/react-native` (~7.11.0). Initialised at module scope in
`app/_layout.tsx`; the root component is exported as `Sentry.wrap(RootLayout)`.
All app-level policy lives in `src/services/sentry.ts` as exported functions the
`Sentry.init` call composes.

**Disabled without a DSN.** `enabled: !!sentryDsn`, and `enableNative`,
`enableNativeCrashHandling`, `enableNativeFramesTracking` are all gated on the
same value. Running the dev client against local Metro does not load the
EAS-only `EXPO_PUBLIC_SENTRY_DSN`, and in that state the native SDK cannot
connect — `captureException` throws *"cannot connect to sentry native sdk"* and
takes the calling app flow down with it. Gating makes Sentry a no-op instead.

**No screenshots, fully masked replay.** `attachScreenshot: false` at init, and
the replay integration is constructed with both masks on:

```ts
Sentry.mobileReplayIntegration({
  maskAllText: true,
  maskAllImages: true,
}),
```

The two are enforced in different places on purpose — screenshots at init,
replay masking in `buildSentryIntegrations` — so neither can be re-enabled by
editing one line.

**Android reports under its own project.** `resolveSentryDsn(Platform.OS, …)` in
`src/services/sentry.ts` prefers `EXPO_PUBLIC_SENTRY_DSN_ANDROID` on Android and falls back
to `EXPO_PUBLIC_SENTRY_DSN` for every platform (GOO-498). The split has to live in code: EAS
environment variables are scoped to `development` / `preview` / `production` and never to a
platform, so a single build profile cannot carry two DSNs. The fallback is what makes it
non-breaking rather than a convenience — an Android build without the new variable reports
to `goodparts-ios` exactly as before, instead of resolving to nothing and tripping the gate
described directly above.

**Android source maps upload to that project too.** The `@sentry/react-native` config plugin
takes one `project` and writes it into both `ios/sentry.properties` and
`android/sentry.properties`, so app.json keeps it at `goodparts-ios` and
`./plugins/withSentryAndroidProject` (registered after it, `{ "project": "goodparts-android" }`)
rewrites only Android's `defaults.project`. URL, org and the `SENTRY_AUTH_TOKEN` fallback are
left as the Sentry plugin wrote them. The rewrite is a finalized mod, not a dangerous one:
dangerous mods run last-registered-first, so a dangerous mod listed after Sentry's would run
before Sentry's own write and be overwritten. `sentrySourceMapProjectContract.test.ts` holds
the plugin order and options (GOO-498).

**OTA bundles upload by debug ID, per platform (GOO-819).** `metro.config.js` uses
`getSentryExpoConfig`, so every exported Hermes bundle registers the debug ID its `.hbc.map`
carries. `publish-production-update.yml` sets `upload_sentry_sourcemaps: false` on the update
job, because EAS's built-in step failed silently and could target only one project. Its
`after_update` hook hands the published `dist` to a separate `upload_sourcemaps` job (its
`eas/upload_artifact` paths are relative to the repo root, so they read `apps/goodparts/dist/...`).
That job
runs `scripts/upload-ota-sourcemaps.mjs`, which uploads `ios` to `goodparts-ios` and `android`
to `goodparts-android` with `sentry-cli sourcemaps upload --debug-id-reference`. Org and project
are passed per command, and `SENTRY_AUTH_TOKEN` comes from the production EAS environment. Maps
carry no release or dist on purpose. An OTA event keeps its store binary's `release`
(`<bundleId>@<version>+<build>`) and `dist` (`<build>`), adds `contexts.ota_updates.update_id`,
and resolves by debug ID. The job depends on the publish, and nothing depends on it, so an
upload failure turns the run red without affecting the published update. The hook's hand-off
step sets `ignore_error`, so an artifact-service failure leaves `publish_update` green (it
shipped) and surfaces as a red `upload_sourcemaps`; re-running `publish_update` or the workflow
would publish the commit again. `updates_json` is read for the log only: unreadable, it is a
warning; a roll back to embedded is fatal. The upstream `updates_json` expression belongs in
the upload job's `env`, as documented by [Expo's workflow syntax](https://docs.expo.dev/eas/workflows/syntax/#jobsjob_idenv).
A run-step `env` override is passed literally by `@expo/steps` (GOO-823); the upload inherits
the interpolated job value instead. `scripts/ota-sourcemaps.test.mjs` holds this placement
contract alongside the upload tests. ci.yml runs the same
script's `check` mode on every PR's export, so a Metro change that stops registering the ID
fails before merge.

**Breadcrumbs are replaced, not configured.** `buildSentryIntegrations` filters
the default `Breadcrumbs` integration out of the defaults array and installs its
own with `console: __DEV__`. `beforeBreadcrumb` then runs `filterAppBreadcrumb`,
which drops any `console` breadcrumb outside `__DEV__` and rewrites URLs on
`xhr` / `http` breadcrumbs through `sanitizeBreadcrumbUrl`. That function
replaces the value of any query parameter in `SENSITIVE_QUERY_KEYS` —
`token`, `access_token`, `refresh_token`, `api_key`, `apikey`, `key`,
`password`, `secret`, `email`, `auth`, `authorization` — with `[filtered]`, and
returns the URL unchanged if it does not parse.

**Identity is an app-scoped random id, never the uid (GOO-1016).** The apps share
one sign-in, so a raw Supabase uid on events would let Sentry data be joined across
apps. `bindAppSentryUser` (`src/services/sentryUserBinding.ts`), called from the root
layout, follows the journal store's uid and sets `Sentry.setUser({ id })` to a
`gp-` + 32-hex id minted on the device and kept in AsyncStorage
(`goodparts:sentry-user-id`). It is stable for one account on one install, cleared
at once on sign-out, and replaced when a different uid signs in. It is not derived
from the uid. `beforeSendEvent` keeps `user` only as exactly that id and drops
anything else (a leaked uid, email or IP). Native crashes read the native scope,
which `setUser` fills, so the value set must be safe already. When no user is set
(every cold launch until auth bootstrap and the AsyncStorage read resolve, signed
out, or between clearing the user on a uid change and the new id resolving), the
native SDKs on both iOS and Android put their own per-install installation id in
`user.id`. Release-health sessions (`enableAutoSessionTracking: true`) carry that
installation id as `did` at all times, whatever user is set: sentry-cocoa 8.58.0
`SentryHub` and sentry-java 8.31.0 `Scope.startSession` take it from the
installation, not from the scope user. It is random and app-scoped, so it does not
join apps, but it is shared by every account on the install, so sessions, and
native crashes from those moments, can link accounts on one device. `beforeSend`
drops it from JS events; native crashes and sessions never reach `beforeSend`.
The public subprocessor entry names both cases. Superseded: until GOO-1016 this set `{ id: uid }` and never cleared it on
sign-out; issues created before then stay keyed to the old value.

**`beforeSend` drops two classes of event, both dev-only.** Events raised under
Jest on iOS in `__DEV__`, and stale-dev-build "native module missing" crashes
matched by `isDevOnlyNativeModuleError` — `cannot find native module`,
`turbomoduleregistry.getenforcing`, `verify that a module by this name is
registered`. Those come from a dev build whose JS is ahead of its native binary,
which a self-consistent production build cannot produce. The `__DEV__` guard is
load-bearing: a **production** OTA that ships JS requiring a native module
absent from the installed binary is a real incident and must still report. That
is precisely the failure described in
[008-ota-runtime-version](008-ota-runtime-version.md).

**Navigation.** `Sentry.reactNavigationIntegration` with
`useFullPathsForNavigationRoutes: true` and `enableTimeToInitialDisplay`
disabled under Expo Go. The container ref is registered from the root layout in
an effect keyed on the navigation ref and root navigation state.

**Expected failures are not errors.** The store's submit paths check
`isExpectedGateRejection(e)` before capturing: a trial/quota rejection from
`submit_entry` is handled by the paywall and is not a bug. Genuine failures are
captured with structured tags (`module`, `phase`, `operation`, `flow`, `code`).
Supabase/PostgREST errors are bare objects (`{message, code, details, hint}`)
which Sentry would otherwise render as a useless *"keys: message"* event, so the
store lifts those fields into `extra` explicitly.

Push-token registration downgrades Expo endpoint 5xx responses and the narrow
ExpoModulesCore `fetch failed` / `network connection was lost` signature to a
warning. Connectivity can disappear during registration; the next launch retries.
Client-side 4xx responses remain errors.

**Sampling.** `tracesSampleRate: 1.0`, `profilesSampleRate: 1.0`,
`enableAutoSessionTracking: true`, `sessionTrackingIntervalMillis: 30000`,
`maxBreadcrumbs: 100`.

## Rationale

- The privacy defaults are not a configuration preference; they are the
  condition under which remote monitoring is acceptable for this product at all.
  Everything that could carry entry text — screenshots, replay, console
  breadcrumbs, URL query strings — is off or masked, and each is documented in
  place with the reason.
- Policy lives in `src/services/sentry.ts` rather than inline in the `init`
  object because `.tsx` files are not in `collectCoverageFrom` and `.ts` files
  carry a 100 % threshold. `sanitizeBreadcrumbUrl`, `filterAppBreadcrumb`,
  `buildSentryIntegrations`, and `isDevOnlyNativeModuleError` are pure over
  their inputs, so every branch that decides whether something is sent to a
  third party is a tested branch. See
  [covered-pure-helper](../knowledge/patterns/covered-pure-helper.md).
- Full trace and profile sampling is affordable at this volume and is what makes
  the pipeline and recording flows debuggable at all. It is a volume decision to
  revisit, not a correctness one.
- Filtering expected gate rejections keeps the issue stream meaningful — a paywall
  hit is a product event, and drowning real save failures in them would defeat
  the purpose.

## Alternatives Considered

**No remote monitoring.** Rejected: the failure modes that matter here —
native-module crashes at bundle init, RPC failures behind a timeout, whisper
model download failures — are unreproducible on a developer machine and invisible
without reporting.

**Sentry with default integrations.** Rejected outright. Defaults include
screenshot attachment and unmasked replay, which for this app means shipping the
user's journal to a third party.

**Console-only logging plus store review crash reports.** Rejected: store crash
reports are aggregated, delayed, and carry no app context (which entry, which
pipeline stage, which backend path), and console output does not exist on a
user's device.

**Configuring breadcrumbs via `init` options instead of replacing the
integration.** Rejected: `buildSentryIntegrations` receives the resolved default
array, so filtering `Breadcrumbs` out and re-adding a configured instance is the
form that can be asserted in a test — the option form cannot.

## Outcomes

- Production reports crashes, unhandled rejections, and explicitly captured
  store/pipeline failures with route context and an anonymous user id, and
  carries no journal content.
- The dev-only `beforeSend` filters keep stale-dev-build noise out of the issue
  stream (GOODPARTS-IOS-P / -T) without hiding the production version of the same
  crash class.
- Android crash reports file under `goodparts-android`: `EXPO_PUBLIC_SENTRY_DSN_ANDROID` is
  set in the EAS production environment (GOO-498, 2026-09-13). Android release source maps
  follow them there from store build 100 (GOO-816) onwards; builds before it uploaded
  Android maps to `goodparts-ios`, so their Android frames in `goodparts-android` do not
  symbolicate (GOO-498, 2026-09-30).
- OTA-delivered events symbolicate against the update's own maps, by debug ID, from the first
  publish after GOO-819. The first real proof is possible only from store build 100 (GOO-816),
  since OTAs from main reach no earlier build; until then the evidence is the
  `upload_sourcemaps` job log (project and debug ID per platform).
- Sentry breadcrumbs are also used deliberately as flow markers via
  `addAppBreadcrumb` — auth bootstrap, journal load, save — so an error event
  arrives with the sequence that produced it.

## Related

- [001-tech-stack](001-tech-stack.md)
- [008-ota-runtime-version](008-ota-runtime-version.md)
- [011-testing-strategy](011-testing-strategy.md)
- [004-backend-supabase-over-firebase](004-backend-supabase-over-firebase.md)
- [feature-privacy-controls](../intent/feature-privacy-controls.md)
- [feature-pipeline-visibility](../intent/feature-pipeline-visibility.md)
- [covered-pure-helper](../knowledge/patterns/covered-pure-helper.md)
- [config-contract-test](../knowledge/patterns/config-contract-test.md)

## Status

- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted
- **Note**: Documented from existing implementation
- **Updated**: 2026-09-13 — Android events report to `goodparts-android` via
  `EXPO_PUBLIC_SENTRY_DSN_ANDROID` (GOO-498)
- **Updated**: 2026-09-30 — Android source maps upload to `goodparts-android` via
  `plugins/withSentryAndroidProject.js`; iOS stays on `goodparts-ios`. Moves the Expo
  fingerprint on both platforms, so it ships with store build 100 (GOO-816), not OTA (GOO-498)
- **Updated**: 2026-09-30 — OTA source maps upload per platform by debug ID; Sentry Metro
  plugin (GOO-819)
- **Updated**: 2026-10-06 — Publish output interpolation in job-level `env` (GOO-823);
  live update/runtime ID logging remains to be verified on the next normal publish.
