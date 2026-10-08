# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Critical: Expo v57

Read the exact versioned docs at https://docs.expo.dev/versions/v57.0.0/ before writing any Expo API code. The following gotchas landed as breaking changes in SDK 56 and still apply in SDK 57: `expo-file-system` moved download helpers to a legacy subpath, and `expo-audio` requires calling `setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })` BEFORE starting mic capture on iOS — otherwise recording throws `RecordingDisabledException` ("Recording not allowed on iOS"). Reset `allowsRecording: false` after stopping so playback isn't stuck in record mode. (SDKs before 56 implied the recorder managed its own session; newer SDKs do not.) Capture streams raw PCM from the mic via `@fugood/react-native-audio-pcm-stream`, not `expo-audio`'s `AudioRecorder`; the PCM is buffered and transcribed as one WAV after stop.

## Build, Test, and Run

```bash
npm start                 # Expo dev server
npm run ios               # Run on iOS simulator
npm run android           # Run on Android emulator
npm test                  # Jest (jest-expo preset)
npm run test:ci           # Jest with --forceExit --coverage
npm run typecheck         # tsc --noEmit
npx jest path/to/test    # Run single test file
eas build --profile development  # Dev client build
eas build --profile production   # Production build
eas submit --profile production   # Submit to App Store; Android: draft on the production track (docs/android-play-release-runbook.md)
```

Tests live in `__tests__/**/*.test.ts` or `__tests__/**/*.test.tsx`. Coverage threshold, checked
only by `npm run test:ci` (plain `npm test` never collects coverage): 100% on `src/**/*.ts` —
**minus the `collectCoverageFrom` exclusion list** in package.json, including
`supabase/secureStorage.ts`, `store/journalStore.ts`, and effectful hooks. `services/recording.ts`
is covered at 100% by native-edge lifecycle and queue harnesses.

Treat that list as a hazard, not a footnote: a change inside an excluded file is invisible to the
gate. Rewriting `STORE_OPTIONS` to `SecureStore.WHEN_UNLOCKED` — the exact GOODPARTS-IOS-17
regression — passed typecheck and all 3037 tests (GOO-588), and GOO-586's unbounded retry loop
lived in an excluded file too. Two ways to cover one anyway:

- **Static-source assertion**, for a contract no unit test can reach:
  `src/__tests__/secureStoreOptionsContract.test.ts`, `recordingProviderMount.test.ts`,
  `expoConfigContract.test.ts`.
- **Drive the module through a harness**, when the bug lives in the wiring rather than a pure
  function: `services/__tests__/recordingDiscardRace.test.ts` mocks only the native and network
  edges and lets the queue, persistence and drain run for real.

Component tests use `@testing-library/react-native` v14, whose `render()` is async (`await render(...)`). `react-test-renderer` is banned from `src/` (GOO-393).

## Environment Variables

| Variable | Required | Purpose |
|----------|----------|---------|
| `EXPO_PUBLIC_SENTRY_DSN` | Yes | Sentry error reporting |
| `EXPO_PUBLIC_SENTRY_ENABLE_IN_DEV` | No | `"1"`/`"true"` lets a `__DEV__` build report to Sentry. Off by default: a DSN alone used to be enough, so the store-capture simulator run filed 15 production events and three P1 issues (GOO-692). |
| `EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY` | Production iOS | RevenueCat IAP |
| `EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY` | Production Android | RevenueCat IAP |
| `EXPO_PUBLIC_USE_SUPABASE` | Supabase mode | `"true"` routes to Supabase; else Firebase/Firestore |
| `EXPO_PUBLIC_SUPABASE_URL` | With Supabase | Supabase project URL |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | With Supabase | Supabase anon key (or `EXPO_PUBLIC_SUPABASE_KEY`) |

## Gotchas

- **Expo Go NOT supported** — `whisper.rn` is a native module. Use `eas build --profile development` for a dev client.
- **Whisper model is `ggml-base.en.bin`, ~148MB** (`WHISPER_MODEL_BYTES = 147964211`), pinned to an immutable revision SHA; downloaded once into `${documentDirectory}whisper/`, cache validated by exact byte count; onboarding + `RecordingProvider` pre-warm it. The earlier ~488MB `ggml-small.en.bin` is purged by `purgeStaleModels`.
- **Transcription is whole-file, not realtime** — PCM is buffered in memory during a take (`@fugood/react-native-audio-pcm-stream`); on stop it is assembled into one 16 kHz mono WAV and transcribed by `whisper.rn`'s `transcribe(filePath)` in a single-flight background worker. There is **no live preview** — `partialTranscript` is only ever set to `''`. Realtime slicing was tried and reverted: it cut recordings short and dropped audio at slice boundaries. See `context/decisions/002-on-device-transcription.md`.
- **Two transcription engines, one selectable** — on-device `whisper.rn` (above), or cloud: the WAV goes to the private `entry-audio` bucket via a signed upload URL, `submit_audio_entry` enqueues it, and the worker sends it to AssemblyAI and deletes the audio. **For v1, `ON_DEVICE_TRANSCRIPTION_SELECTABLE` in `src/services/transcription/transcriberConfig.ts` is `false`** (GOO-574): the onboarding step renders as cloud disclosure rather than a choice, the Settings → Transcription row is hidden, and a stored on-device choice is ignored by `resolveEffectiveEngine`. The engine itself is untouched and is still the fallback whenever `cloudTranscriptionEnabled()` is false. Consent is stamped by the onboarding step; `TranscriptionConsentModal` remains the residual safety net for anyone who skipped it, and while the gate is off declining it drops the take instead of switching engines.
- **Backend flag** — `EXPO_PUBLIC_USE_SUPABASE=true` routes to Supabase (`submit_entry` RPC, Supabase Realtime, the AWS-hosted worker); otherwise Firebase/Firestore. Both branches live in `journalStore.ts`.
- **RevenueCat dev fallback** — uses test API key in `__DEV__` when env vars are missing. Production builds crash without real keys.
- **No audio foreground service** — the app records mic only in the foreground (auto-stops on background via `recordingUtils.shouldStopRecordingOnAppState`: at once on iOS; on Android when the OS silences the mic, or after a 10 s grace measured on the PCM stream, because Android pauses JS timers while the app is away. The take is cut where the app was left; GOO-742) and insight speech stops on background, so neither uses an Android foreground service. The `expo-audio` plugin is configured with `enableBackgroundPlayback: false` + `enableBackgroundRecording: false` in `app.json` specifically to stop it emitting `FOREGROUND_SERVICE*` permissions and the `AudioControlsService` (which trip Google Play's "undeclared foreground service" warning). **If you ever add expo-audio playback with lock-screen/now-playing or background audio, you must flip `enableBackgroundPlayback` back to `true`** (and re-declare the FGS use in Play Console).

## Architecture

GoodParts is an **Internal Family Systems (IFS) journaling app** built with Expo SDK 57, React Native 0.86, and TypeScript 6. Users speak journal entries transcribed on-device via `whisper.rn` (whole-file, after stop), then analyzed through a backend pipeline that detects IFS "parts," people, relationships, and generates insights. **Backend: Supabase** (Postgres + a worker on AWS EC2, at `backend/` in this repo) when `EXPO_PUBLIC_USE_SUPABASE=true` (production); a legacy Firebase Cloud Functions / Firestore path is the fallback. Both paths live behind the same Zustand store.

### Source Layout

```
src/
├── store/journalStore.ts    # Zustand store (entries, parts, mentions, insights, pipeline)
├── data/model.ts            # TypeScript interfaces + demo data
├── data/pipeline.ts         # Stage definitions, progress math, job types
├── supabase/                # config (USE_SUPABASE flag), journal.ts (submit_entry, loadPrompts, ...)
├── firebase/config.ts       # Firebase init + anonymous auth (fallback path)
├── revenuecat/              # IAP provider, config, error helpers
├── services/                # recording (buffer PCM, transcribe whole WAV on stop), sentry, notifications, onboardingState
├── hooks/                   # usePipelineJobs, useWhisperModelPreparation, useRecordingFlow
├── theme/                   # ThemeContext + useTheme (light/dark, text scale)
├── components/              # Shared UI + journal-specific, navigation
└── design-tokens/           # Colors + ColorsDark, Typography (DM Serif + DM Sans), spacing (Spacing/Radius/Shadow)
```

### Routing (expo-router, file-based)

```
app/
├── index.tsx              # Splash → redirect to onboarding or journal
├── onboarding.tsx         # 5-step onboarding + whisper model download
├── _layout.tsx            # Root: Sentry, RevenueCat, SafeArea, Stack navigator
├── (tabs)/
│   ├── _layout.tsx        # Tab navigator with custom NativeTabBar
│   ├── journal.tsx        # Main journal: record entries, pipeline status
│   ├── mentions.tsx       # People, places, situations mentioned
│   ├── parts.tsx          # IFS parts catalog
│   ├── insights.tsx       # AI-generated insights
│   └── settings.tsx       # Settings (hidden from tab bar)
└── activity/
    ├── _layout.tsx        # Stack navigator for activity screens
    ├── index.tsx          # Activity feed
    ├── [id].tsx           # Single job detail
```

More stacks under `app/`: `entry/`, `part/`, `mention/`, `insight/`, `prompt/`, `visit/`, `settings/` (sub-screens), plus `ask`, `history`, `letter`, `system`, `self-finding`.

### State Management

**Zustand** (`src/store/journalStore.ts`) — single store holding entries, parts, mentions, insights, `serverPrompts`, pipeline statuses, and auth state. Every method branches on `USE_SUPABASE`: the Supabase path calls RPCs (`submit_entry`, …) via `src/supabase/journal.ts` with Supabase Realtime for live pipeline progress; the Firebase path uses anonymous auth + Firestore snapshots.

### Data Flow

1. User records → `src/services/recording.ts` buffers PCM, writes one WAV on stop, and a background worker transcribes the whole file (no live preview; the take returns to the feed immediately with a pending card)
2. Entry submitted via `submit_entry` RPC → `entries` row, status `"received"` (Firebase path: `addDoc` to `users/{uid}/entries`)
3. Worker pipeline (`backend/worker/`, on AWS): `received → cleaning → analyzing → detecting_persons → mapping → enriched`, then post-enrichment stages (suggest-prompts, part summaries). The Firebase fallback alone adds `forecasting → synthesizing`.
4. `usePipelineJobs` subscribes to Supabase Realtime (or Firestore snapshots) for live progress
5. On pipeline completion (`enriched` or `failed`), store reloads all data

### Key Integration Points

- **Supabase** (`src/supabase/`, primary when `USE_SUPABASE`): anonymous auth (`ensureSupabaseAuth()`), Postgres RPCs (`submit_entry`, `reanalyze_entry`), Realtime. The pipeline worker lives at `backend/worker/` and the DB migrations at `backend/supabase/migrations/`. They were a separate repo until the monorepo fold; anything describing them as one is stale. Since the GOO-945 cutover (2026-10-07) the worker runs on one AWS EC2 host at `https://worker.goodparts.ai`, released with `backend/worker/deploy.sh` (runbook: `backend/worker/aws/README.md`). The Cloud Run service `goodparts-worker` in `goodparts-prod` is now only a temporary request-only webhook relay.
- **Firebase** (`src/firebase/config.ts`, fallback): Anonymous auth with AsyncStorage persistence, Firestore. Project: `goodparts-prod`. Call `ensureAuthenticated()` before Firestore operations.
- **RevenueCat** (`src/revenuecat/`): IAP via `react-native-purchases`. Provider wraps root layout. Entitlement: `GoodParts Pro`. Products: annual and monthly (`src/revenuecat/config.ts`); there is no lifetime purchase. Falls back to test API key in `__DEV__`.
- **Sentry** (`src/services/sentry.ts`): Error monitoring with React Navigation integration, mobile replay, breadcrumb filtering. Sensitive query params sanitized. Console breadcrumbs only in dev.
- **Notifications** (`src/services/notifications.ts`): Expo push notifications, set up during app init.

### Design System

- **Colors** (`src/design-tokens/colors.ts`): Warm palette (background `#f4f1ec`, primary `#3f5038`, accent `#c4956a`) + `ColorsDark` (a real dark palette, not a filter). Role colors for IFS parts (manager, exile, firefighter, protector, unknown).
- **Theme** (`src/theme/ThemeContext.tsx`): `useTheme()` returns the resolved `colors` + scheme + text scale. **Consume colors via `useTheme`, not the raw `Colors` constant** (or dark mode won't apply).
- **Typography** (`src/design-tokens/typography.ts`): DM Serif Display (headings) + DM Sans (body), as RN StyleSheet constants.
- **Spacing/Radii/Shadows** (`src/design-tokens/spacing.ts`): `Spacing`, `Radius`, `HitTarget` (44), `Shadow` (RN presets) mirroring the shared design-system tokens.

### Pipeline Stages

Defined in `src/data/pipeline.ts`, ordered by the generated `src/data/entry-stage-keys.ts` (do not edit; regenerate with `node scripts/generate-app-contracts.mjs` from the repo root). Each stage has a `key`, `gentle` (user-facing), `tech` (technical description), `icon`, and `sub` (sub-steps). The `usePipelineJobs` hook maps entry statuses to these stages and computes progress for the UI.

### Navigation

Custom `NativeTabBar` (`src/components/navigation/`) with platform-specific implementations (`.ios.tsx`, `.android.tsx`). Uses SF Symbols on iOS. Tab config in `tabConfig.ts`.

## CI

GitHub Actions (`.github/workflows/ci.yml`) on the self-hosted Linux pool. The `ci` job's first step skips the rest when nothing the app reads changed (GOO-583); otherwise: Node 22.23.2, `npm ci`, typecheck, `npm run test:ci`, `expo export` for both platforms, and the PostgREST embed check. 25-minute timeout. The `deps` job runs the dependency gate when the app's package files, root npm files, the gate script, `ci.yml` or `.github/actions`/`.github/scripts` changed, or when the PR's base is not `main`; its detect step in `ci.yml` is the source of truth.

## EAS Build

Five profiles in `eas.json`: `development` (dev client, internal), `preview` (simulator, internal), `production` (auto-increment), `development-tf` (dev client via TestFlight / Play internal) and `internal` (production-channel AAB to Play internal). App store connect ID: `6757692886`. Every push to `main` publishes a production OTA via `.eas/workflows/publish-production-update.yml`. Merged is not shipped: confirm in `eas workflow:runs`.
