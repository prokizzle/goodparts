# Transcription Phase 3 — Cloud default + on-device opt-out + just-in-time consent

Status: **Design approved.** Successor to Phase 2 (cloud `cloudAssemblyAI` engine + `transcribe`
Edge Function, both merged, shipping dark behind `EXPO_PUBLIC_CLOUD_TRANSCRIBE` +
`EXPO_PUBLIC_USE_SUPABASE`). See `docs/transcription-redesign.md` and the Phase 1/2 plans.

## 1. Goal

Make cloud transcription the **user-selectable default** with an on-device ("Private mode")
opt-out, and gate the first off-device upload behind a **just-in-time consent** modal —
turning the Phase 2 dark flag into a real, chooseable feature.

## 2. Hard compliance constraint (shapes the whole design)

Flipping the *live* default to cloud for real users is legal ONLY after the ops/legal work
is done: the App Store Connect **App Privacy label** (currently filed as "Audio Data NOT
collected — on-device") must be re-filed to declare Audio Data collection + the third-party
processor; a **BAA** with AssemblyAI signed (pending the PHI legal call); and the **privacy
policy** updated. None of that is code.

Therefore: **this phase builds all the code, but the live activation stays gated behind the
existing `EXPO_PUBLIC_CLOUD_TRANSCRIBE` + `EXPO_PUBLIC_USE_SUPABASE` flags.** With the flags
off (the production default until compliance clears), every path resolves to on-device
whisper — zero behavior change. Flipping the flags on (post-compliance, a build/config
change the human makes) activates the cloud-default UX built here.

## 3. Architecture — units and boundaries

Five small, independently-testable units plus wiring:

| Unit | File | Responsibility | Depends on |
|---|---|---|---|
| Preference state (pure) | `src/services/transcriptionPreferenceState.ts` | Pure reducers/selectors over `{choice, cloudConsentGrantedAt}`; resolve the effective engine given choice + flags + consent | types only |
| Preference store (async) | `src/services/transcriptionPreference.ts` | AsyncStorage read/write + an in-memory cache (sync getter) hydrated at init and on change | state unit, AsyncStorage |
| Selection wiring | `src/services/transcription/registry.ts` (extend) + `recording.ts` (feed stored choice) | Pass the cached choice into `activeTranscriberId(storedChoice)` | preference cache |
| Consent gate | `recording.ts` recording flow + a `TranscriptionConsentModal` component | Before first cloud upload, if consent missing → show modal; accept stamps consent, decline falls back on-device for that entry | preference store |
| UI surfaces | onboarding step + Settings row + consent modal | Present choice; persist it | preference store, existing UI patterns |

Follow the existing preference-service pattern (`onboardingState.ts` / `appearancePreferences.ts`):
pure state module (100% tested) + a thin async wrapper (glue, coverage-excluded if it can't be
unit-tested).

## 4. Data model

```ts
type TranscriptionChoice = 'cloud' | 'onDevice';
interface TranscriptionPreference {
  choice: TranscriptionChoice | null;       // null = not yet chosen (onboarding pending)
  cloudConsentGrantedAt: number | null;     // epoch ms; null = consent not yet given
}
```

Persisted under one AsyncStorage key (e.g. `@goodparts/transcriptionPreference`). Hydrated into
an in-memory cache at app init so `getActiveTranscriber()` (synchronous, in the hot recording
path) reads it without an async hop; the cache is refreshed whenever the setting changes.

## 5. Effective-engine resolution (pure — the heart of the phase)

`resolveEffectiveEngine({ choice, consentGrantedAt, cloudEnabled })`:

- `cloudEnabled` = `cloudTranscriptionEnabled()` (the Phase-2 dual-flag gate). **If false →
  always `whisperOnDevice`** (production default until compliance; zero behavior change).
- If `cloudEnabled`:
  - `choice === 'onDevice'` → `whisperOnDevice` (explicit private mode).
  - `choice === 'cloud'` OR `choice === null` (default) → `cloudAssemblyAI` **iff**
    `consentGrantedAt != null`; else the engine is cloud *intent* but the flow must obtain
    consent first (see §6). For selection purposes the resolver returns `cloudAssemblyAI`;
    the recording flow enforces the consent gate before actually uploading.

Feed the resolved id through `activeTranscriberId(storedChoice)` (Phase 2 already accepts a
`storedChoice`; today `getActiveTranscriber()` passes none). Phase 3 passes the cached choice.

## 6. Consent gate (just-in-time, first upload)

In the recording/transcription flow, immediately before the first cloud upload of the session/user:

1. If the effective engine is `cloudAssemblyAI` and `cloudConsentGrantedAt == null`:
   surface `TranscriptionConsentModal` — copy: "Your recording is sent securely off-device,
   transcribed, and then deleted. It's never used to train AI. You can switch to Private
   (on-device) mode anytime in Settings."
   - **Accept** → stamp `cloudConsentGrantedAt = now`, persist, proceed with the cloud upload.
   - **Decline** → transcribe this entry on-device (whisper) for now; leave `choice` unchanged
     (they can still pick Private mode explicitly). Do NOT loop the modal within the same entry.
2. Once consented, subsequent cloud uploads skip the modal.

The `cloudAssemblyAI` transcriber does not itself know about consent — the flow guarantees it.
This keeps the transcriber a pure engine.

## 7. UI surfaces

- **Onboarding step "How your words are transcribed"** — two options, *Cloud (recommended)*
  (instant, no download) and *Private / on-device* (never leaves device; downloads the ~148 MB
  model with the existing `recordModelStatus` progress UI). Selecting persists `choice`.
  Completion stays non-blocking (the 2.1 fix) regardless of choice.
- **Settings row** — switch engine later; switching to on-device triggers the whisper download
  flow; switching to cloud will re-prompt consent on next upload if not yet granted.
- **Consent modal** — the §6 component.

## 8. Copy changes (required with this phase)

Rewrite the mic/onboarding "your voice stays on-device and is never stored in the cloud as
audio" line — false under cloud default. Reframe around the on-device *option* + the
no-training promise. Consent-modal copy per §6. (App Privacy label / policy are ops, §2.)

## 9. Error handling

- Preference read failure at init → fall back to `choice: null` (default resolution), log to
  Sentry; never block app start.
- Consent persist failure → still allow the in-session upload (the modal was accepted) but
  re-prompt next launch (fail toward asking again, not toward silent cloud upload).
- Cloud transcribe failure on an entry → the existing `cloudAssemblyAI` stable-message +
  Sentry `cause` path (Phase 2); the entry can be retried; no automatic silent fallback to
  on-device (that would send audio to two providers).

## 9.5 Offline handling (surfaced by the Phase-3 scope reasoning — REQUIRED)

Default-cloud users never download the whisper model, so with no network they have **no engine
at all**. Journaling frequently happens in low-signal moments, so this must be designed, not
left to a raw fetch failure:

- **Detect offline before upload** (reuse `useNetworkStatus`). If the effective engine is cloud
  and the device is offline: **do NOT drop the recording.** Capture the WAV, enqueue the entry
  as `pending-transcription`, and surface a clear card state — "Saved. We'll transcribe this
  when you're back online." Retry the cloud upload automatically when connectivity returns
  (the pipeline/queue already models pending states).
- **Audio-at-rest caveat:** queuing means the WAV persists locally until transcribed. Scope it
  to app-private storage, delete immediately after a successful transcript, and cap/expire
  stale queued audio — the queued WAV is on-device only (not "audio at rest" on a server), so
  it does not change the cloud privacy posture, but document it.
- **On-device as the offline-capable choice:** the Settings/onboarding copy for "Private /
  on-device" should note it works fully offline — it is the answer for users who journal
  without reliable connectivity, in addition to being the privacy choice.
- Do NOT silently auto-switch a cloud user to on-device when offline (they have no model
  downloaded, and it would muddy the consent/data model). Queue-and-retry is the behavior.

## 10. Testing

- `transcriptionPreferenceState.ts` — 100% unit coverage: `resolveEffectiveEngine` across the
  full matrix (flag off/on × choice null/cloud/onDevice × consent null/set), reducers for
  set-choice / grant-consent.
- `registry.ts` — extend for choice-passed resolution.
- Preference async wrapper + recording-flow consent gate + UI — RN glue; follow the repo's
  coverage-exclusion convention (exclude the pure-untestable glue, keep logic in tested pure
  units). Consent-gate decision logic (should-prompt) extracted to a pure tested helper.
- Manual: onboarding pick cloud → record → consent modal → accept → cloud transcribes; pick
  Private → whisper download → on-device; Settings switch both ways; decline consent → on-device
  fallback; flag OFF → everything whisper (compliance safety).

## 11. Out of scope (ops/legal — before flag-on) & later

- App Privacy label re-file, BAA signature, privacy-policy update, PHI legal classification (§2).
- Long-audio segmentation, async+webhook poll redesign, `transcribeWithWhisper` tightening
  (carried Phase-2 follow-ups).
- iOS 26 SpeechAnalyzer native module (a later on-device optimization).

## 12. Compliance gate summary (do NOT flip the flags without these)

1. App Privacy label declares Audio Data + processor.  2. BAA signed (or PHI-not-required legal
sign-off).  3. Privacy policy updated.  4. Consent gate (built here) verified on device.
