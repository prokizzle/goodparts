# AGENTS.md

## Critical: Expo v57

Read the exact versioned docs at https://docs.expo.dev/versions/v57.0.0/ before writing any Expo API code.

Capture streams raw PCM from the mic via `@fugood/react-native-audio-pcm-stream` (`LiveAudioStream`, 16 kHz mono 16-bit) into an in-memory buffer — **not** `expo-audio`'s `AudioRecorder`. On stop the buffer is assembled into one WAV and a single-flight background worker transcribes the **whole file** with whisper.rn's `transcribe(filePath)`.

There is **no live preview**. `partialTranscript` exists on the state shape but is only ever set to `''` — it is never populated during a take. Realtime slicing was tried and reverted: it cut recordings short and dropped audio at slice boundaries (`src/services/recording.ts`, "Transcription model" comment). Do not reintroduce it without reading `@context/decisions/002-on-device-transcription.md`.

Two SDK 56 breaking changes still apply in 57:
- `expo-file-system` moved its download helpers to a legacy subpath.
- `expo-audio` requires `setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true })` **before** starting mic capture on iOS, or it throws `RecordingDisabledException` ("Recording not allowed on iOS"). Reset `allowsRecording: false` after stopping so playback isn't stuck in record mode.

## Setup

```bash
npm install       # Install dependencies
npm start         # Expo dev server
npm run ios       # Run on iOS simulator
npm run android   # Run on Android emulator
```

Use `eas build --profile development` for a dev client build. **Expo Go is not supported** — `whisper.rn` is a native module.

## Development Workflow

- All new code requires TDD: write the test first, verify it fails, implement, verify green, refactor.
- Coverage threshold: 100% on `src/**/*.ts` (enforced in CI). **`.tsx` is not collected** — see the testing decision below for why that shapes where logic goes.
- Run a single test: `npx jest path/to/file.test.ts`
- TypeScript `strict: true`. Run `npm run typecheck` before committing.
- CI (`ci` and `deps` in `.github/workflows/ci.yml`, GitHub-hosted `ubuntu-latest`, Node 22.23.2) reports on every PR. On a PR into `main`, each job's detect step (right after checkout) skips the rest when nothing it reads changed; otherwise a failing typecheck, test run, bundle export, PostgREST embed check or dependency gate blocks merge.

## Testing Instructions

```bash
npm test              # All tests (jest-expo preset), no coverage check
npm run test:ci       # CI mode with --forceExit --coverage; the only run that checks the coverage threshold
npx jest path/to/test # Single test file
```

`@testing-library/react-native` v14 is back for seam tests only: where a covered pure `.ts` module meets the `.tsx` that calls it (`context/decisions/011-testing-strategy.md`). Its `render()` is async (`await render(...)`); `react-test-renderer` is banned from `src/` (GOO-393). `.tsx` stays out of coverage and RTL has no layout engine, so style math goes in pure `.ts` helpers. The standing convention is to push every branch decision into a pure, covered `.ts` helper and keep `.tsx` as thin glue. When a `.tsx` prop is load-bearing, move it into a covered module rather than writing a comment above it.

For Zustand stores, reset state in `beforeEach`:

```ts
useJournalStore.setState({ uid: 'test-user', isAuthenticated: true, entries: [], parts: [], isLoading: false });
```

## Code Style

- TypeScript with `strict: true`. `interface` for object shapes, `type` for unions.
- Immutability is mandatory: always return new objects, never mutate.
- Files: 200–400 lines typical, 800 max. Organized by feature.
- Functions under 50 lines. Avoid nesting deeper than 4. Use early returns.
- No `console.log` in production code. Use Sentry breadcrumbs via `addAppBreadcrumb()`.
- No hardcoded design values. Use `src/design-tokens/`, consumed via `useTheme()` — **not** the raw `Colors` constant, or dark mode won't apply.
- Follow patterns from `@context/knowledge/patterns/`.

## Context Files to Load

Before starting any work, load relevant context:

- `@context/intent/project-intent.md` (always)
- `@context/intent/feature-*.md` (for the specific feature)
- `@context/decisions/*.md` (relevant decisions)
- `@context/knowledge/patterns/*.md` (patterns to follow)
- `@context/knowledge/anti-patterns/*.md` (defects with real history — read before touching recording or entry submission)

## Project Structure

```
root/
├── AGENTS.md
├── CLAUDE.md                 # full architecture reference
├── context/                  # Context Mesh
│   ├── .context-mesh-framework.md
│   ├── intent/
│   ├── decisions/
│   ├── knowledge/{patterns,anti-patterns}/
│   ├── agents/
│   └── evolution/
├── app/                      # expo-router file-based routes
├── src/                      # components, services, store, hooks, design-tokens
├── scripts/                  # CI and release helpers; scripts/shared/ is shared with the sibling app repos
└── tools/biome/              # pinned Biome linter (config in biome.json)
```

## Build and Deploy

```bash
eas build --profile development  # Dev client (internal distribution)
eas build --profile preview      # Simulator build (internal)
eas build --profile production   # Production (auto-increment)
eas submit --profile production  # Submit to App Store (ASC ID: 6757692886); Android: creates a draft on the production track — see docs/android-play-release-runbook.md
```

Production builds require these EAS environment variables:
`EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_KEY`, `EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY`, `EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`.

`scripts/assert-production-env.mjs` asserts this contract before an OTA publishes.

## PR Instructions

- Title format: `<type>: <description>` (feat, fix, refactor, docs, test, chore, perf, ci)
- Run `npm run typecheck` and `npm run test:ci` before pushing.
- Keep PRs small and focused.

## Security

- RevenueCat keys are platform-specific env vars. Dev falls back to a test key — production builds degrade to purchases-unavailable without real keys.
- Sentry sanitizes sensitive query params (token, api_key, password) from breadcrumb URLs.
- Never store secrets in AsyncStorage. Use it only for preferences, onboarding state, the durable transcription queue, and auth persistence.
- Supabase RLS scopes every row to `auth.uid()`.

## AI Agent Rules

### Always
- Load context before implementing.
- Follow decisions from `@context/decisions/`.
- Use patterns from `@context/knowledge/patterns/`.
- Update context after any change.

### Never
- Ignore documented decisions.
- Repeat anything in `@context/knowledge/anti-patterns/`.
- Leave context stale after changes.

### After Any Changes (Critical)
- Update the relevant feature intent if functionality changed.
- Add Outcomes to a decision file if the approach differed from what was decided.
- Update `context/evolution/changelog.md`.
- Create a `learning-*.md` if the change produced a genuine insight.

## Definition of Done

- [ ] A decision file exists before implementation of a new technical approach
- [ ] Code follows documented patterns
- [ ] Documented decisions respected
- [ ] `npm run typecheck` clean
- [ ] `npm run test:ci` passing, coverage threshold met
- [ ] Context updated to reflect the change
- [ ] Changelog updated

## Architecture Notes

See `CLAUDE.md` for the full architecture reference (routing tree, data flow, pipeline stages, design system).

| Area | File |
|------|------|
| Root layout / app shell | `app/_layout.tsx` |
| Splash / redirect | `app/index.tsx` |
| Zustand store | `src/store/journalStore.ts` |
| Supabase client + flag | `src/supabase/config.ts` |
| Supabase RPCs | `src/supabase/journal.ts` |
| Pipeline stages | `src/data/pipeline.ts` |
| Recording + transcription | `src/services/recording.ts` |
| Transcription engine choice | `src/services/transcription/registry.ts` |
| Durable queue (pure) | `src/services/transcriptionQueue.ts` |
| Recording sheet | `src/components/recording/RecordingSheet.tsx` |
| RevenueCat provider | `src/revenuecat/provider.tsx` |
| Sentry config | `src/services/sentry.ts` |
| Design tokens | `src/design-tokens/` |

## Gotchas

- **Whisper model is `ggml-base.en.bin`, ~148MB** (`WHISPER_MODEL_BYTES = 147964211`), pinned to an immutable whisper.cpp revision SHA rather than `main` — `main` moving would silently invalidate every cached copy. Downloaded once into `${documentDirectory}whisper/`, cache validated by exact byte count; onboarding and `RecordingProvider` pre-warm it. Do not bundle. The earlier ~488MB `ggml-small.en.bin` is reclaimed by `purgeStaleModels`.
- **Backend** — Supabase is the only backend. The Firebase/Firestore fallback and the `EXPO_PUBLIC_USE_SUPABASE` flag were removed in GOO-1082.
- **iOS deployment target 18.0**, `useFrameworks: static`, new architecture enabled — set in `app.json` via `expo-build-properties`.
- **No audio foreground service** — recording is foreground-only. `enableBackgroundPlayback: false` + `enableBackgroundRecording: false` in `app.json` exist specifically to stop `expo-audio` emitting `FOREGROUND_SERVICE*` permissions that trip Google Play's undeclared-foreground-service warning. If you ever add lock-screen or background audio, flip these back and re-declare the FGS use in Play Console.
- **`runtimeVersion` policy is `fingerprint`** — the fingerprint hashes native-relevant inputs: the Expo config, native directories, the set of autolinked native modules, and — of `package.json` — only the `scripts` field (measured; see the header of `scripts/check-dependency-bump.mjs`). So adding an npm script moves the runtime version and orphans existing builds from OTA updates, while a JS-only dependency bump does not; a dependency that changes which native modules are autolinked does. Add CI helper scripts as `node scripts/x.mjs`, not as npm script entries. See `@context/decisions/008-ota-runtime-version.md`.
