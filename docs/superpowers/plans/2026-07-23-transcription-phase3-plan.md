# Transcription Phase 3 Implementation Plan — Cloud default + on-device opt-out + JIT consent

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax. Spec: `docs/superpowers/specs/2026-07-23-transcription-phase3-cloud-default-consent-design.md` — read it first.

**Goal:** Turn the Phase-2 dark cloud flag into a real, user-selectable feature — cloud transcription as the default with an on-device "Private mode" opt-out, a just-in-time consent gate on the first off-device upload, and offline queue-until-online — while the **live default stays gated behind the existing flags** so nothing changes for real users until compliance clears.

**Architecture:** A pure preference-state module (`resolveEffectiveEngine` + reducers) drives everything; a thin AsyncStorage store hydrates an in-memory cache so `getActiveTranscriber()` stays synchronous. The recording flow enforces the consent gate and offline queueing before an upload; the `cloudAssemblyAI` transcriber stays a pure engine. UI: an onboarding select step + a Settings row + a consent modal.

**Tech Stack:** Expo SDK 57, RN 0.86, TS 6, Zustand, AsyncStorage, Jest.

## Global Constraints

- **Compliance gate (do NOT flip flags without these — ops/legal, not code):** App Privacy label re-filed to declare Audio Data + processor; BAA signed (or PHI-not-required legal sign-off); privacy policy updated. Until then the production build keeps `EXPO_PUBLIC_CLOUD_TRANSCRIBE`/`EXPO_PUBLIC_USE_SUPABASE` OFF.
- **Zero behavior change with flags OFF:** `cloudTranscriptionEnabled()` false ⇒ every path resolves to `whisperOnDevice`. Every task must preserve this and assert it.
- **Coverage:** 100% on collected `.ts`. Pure logic (`transcriptionPreferenceState.ts`, consent + offline decision helpers) lives in collected, 100%-tested modules; RN/AsyncStorage/UI glue follows the repo's `collectCoverageFrom` exclusion convention (e.g. `transcriptionPreference.ts` glue excluded like `appearancePreferences` async parts / `recording.ts`). Extract every decision into a pure helper rather than excluding logic.
- **Follow existing patterns:** preference service mirrors `src/services/appearancePreferences.ts` (typed prefs, `DEFAULT_*`, `is*` guards, tolerant read); onboarding mirrors the step components under `src/components/onboarding/` + `app/onboarding.tsx`; settings mirror `SETTINGS_SECTIONS`/`SettingsRow`/`resolveRow`.
- **No new provider calls in the app.** Cloud transcription still goes only through the Phase-2 `cloudAssemblyAI` → `transcribe` Edge Function.
- TypeScript: no `any`; `interface` for shapes, `type` for unions.

---

### Task 1: Preference state + effective-engine resolver (pure)

**Files:**
- Create: `src/services/transcriptionPreferenceState.ts`
- Test: `src/services/__tests__/transcriptionPreferenceState.test.ts`

**Interfaces — Produces:**
- `type TranscriptionChoice = 'cloud' | 'onDevice'`
- `interface TranscriptionPreference { choice: TranscriptionChoice | null; cloudConsentGrantedAt: number | null }`
- `const DEFAULT_TRANSCRIPTION_PREFERENCE: TranscriptionPreference`
- `function parseTranscriptionPreference(raw: unknown): TranscriptionPreference` (tolerant of corrupt/partial JSON)
- `function setChoice(pref, choice): TranscriptionPreference` / `function grantConsent(pref, at: number): TranscriptionPreference` (immutable)
- `function resolveEffectiveEngine(input: { choice: TranscriptionChoice | null; cloudEnabled: boolean }): 'whisperOnDevice' | 'cloudAssemblyAI'`
- `function shouldPromptCloudConsent(input: { engine: 'whisperOnDevice' | 'cloudAssemblyAI'; consentGrantedAt: number | null }): boolean`

- [ ] **Step 1: Write the failing test**

```typescript
// src/services/__tests__/transcriptionPreferenceState.test.ts
import {
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  parseTranscriptionPreference,
  setChoice,
  grantConsent,
  resolveEffectiveEngine,
  shouldPromptCloudConsent,
} from '../transcriptionPreferenceState';

describe('DEFAULT_TRANSCRIPTION_PREFERENCE', () => {
  it('starts unchosen with no consent', () => {
    expect(DEFAULT_TRANSCRIPTION_PREFERENCE).toEqual({ choice: null, cloudConsentGrantedAt: null });
  });
});

describe('parseTranscriptionPreference', () => {
  it('reads a valid stored object', () => {
    expect(parseTranscriptionPreference({ choice: 'cloud', cloudConsentGrantedAt: 123 })).toEqual({
      choice: 'cloud',
      cloudConsentGrantedAt: 123,
    });
  });
  it('falls back to defaults for corrupt/partial/wrong-typed input', () => {
    expect(parseTranscriptionPreference(null)).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(parseTranscriptionPreference('nope')).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(parseTranscriptionPreference({ choice: 'bogus' })).toEqual(DEFAULT_TRANSCRIPTION_PREFERENCE);
    expect(parseTranscriptionPreference({ choice: 'cloud', cloudConsentGrantedAt: 'x' })).toEqual({
      choice: 'cloud',
      cloudConsentGrantedAt: null,
    });
  });
});

describe('setChoice / grantConsent are immutable', () => {
  it('setChoice returns a new object with the choice set', () => {
    const p = DEFAULT_TRANSCRIPTION_PREFERENCE;
    const next = setChoice(p, 'onDevice');
    expect(next).toEqual({ choice: 'onDevice', cloudConsentGrantedAt: null });
    expect(p).toEqual({ choice: null, cloudConsentGrantedAt: null });
  });
  it('grantConsent stamps the timestamp without mutating', () => {
    const p = setChoice(DEFAULT_TRANSCRIPTION_PREFERENCE, 'cloud');
    const next = grantConsent(p, 999);
    expect(next.cloudConsentGrantedAt).toBe(999);
    expect(p.cloudConsentGrantedAt).toBeNull();
  });
});

describe('resolveEffectiveEngine', () => {
  it('is always whisper when cloud is disabled (flags off) — zero behavior change', () => {
    expect(resolveEffectiveEngine({ choice: 'cloud', cloudEnabled: false })).toBe('whisperOnDevice');
    expect(resolveEffectiveEngine({ choice: null, cloudEnabled: false })).toBe('whisperOnDevice');
  });
  it('honors an explicit on-device choice even when cloud is enabled', () => {
    expect(resolveEffectiveEngine({ choice: 'onDevice', cloudEnabled: true })).toBe('whisperOnDevice');
  });
  it('defaults to cloud when enabled with cloud/no choice', () => {
    expect(resolveEffectiveEngine({ choice: 'cloud', cloudEnabled: true })).toBe('cloudAssemblyAI');
    expect(resolveEffectiveEngine({ choice: null, cloudEnabled: true })).toBe('cloudAssemblyAI');
  });
});

describe('shouldPromptCloudConsent', () => {
  it('prompts only for cloud without prior consent', () => {
    expect(shouldPromptCloudConsent({ engine: 'cloudAssemblyAI', consentGrantedAt: null })).toBe(true);
    expect(shouldPromptCloudConsent({ engine: 'cloudAssemblyAI', consentGrantedAt: 5 })).toBe(false);
    expect(shouldPromptCloudConsent({ engine: 'whisperOnDevice', consentGrantedAt: null })).toBe(false);
  });
});
```

- [ ] **Step 2: Run test → RED** (`npx jest src/services/__tests__/transcriptionPreferenceState.test.ts`).

- [ ] **Step 3: Implement** (mirror `appearancePreferences.ts` style)

```typescript
// src/services/transcriptionPreferenceState.ts
export type TranscriptionChoice = 'cloud' | 'onDevice';

export interface TranscriptionPreference {
  choice: TranscriptionChoice | null;
  cloudConsentGrantedAt: number | null;
}

export const DEFAULT_TRANSCRIPTION_PREFERENCE: TranscriptionPreference = {
  choice: null,
  cloudConsentGrantedAt: null,
};

const CHOICES: readonly TranscriptionChoice[] = ['cloud', 'onDevice'];

function isChoice(v: unknown): v is TranscriptionChoice {
  return typeof v === 'string' && (CHOICES as readonly string[]).includes(v);
}

/** Tolerant of empty storage, corrupt JSON, and partial/legacy objects. */
export function parseTranscriptionPreference(raw: unknown): TranscriptionPreference {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_TRANSCRIPTION_PREFERENCE };
  const obj = raw as Record<string, unknown>;
  return {
    choice: isChoice(obj.choice) ? obj.choice : null,
    cloudConsentGrantedAt:
      typeof obj.cloudConsentGrantedAt === 'number' ? obj.cloudConsentGrantedAt : null,
  };
}

export function setChoice(
  pref: TranscriptionPreference,
  choice: TranscriptionChoice,
): TranscriptionPreference {
  return { ...pref, choice };
}

export function grantConsent(pref: TranscriptionPreference, at: number): TranscriptionPreference {
  return { ...pref, cloudConsentGrantedAt: at };
}

export type EffectiveEngine = 'whisperOnDevice' | 'cloudAssemblyAI';

/** Cloud only when the dual-flag gate is on AND the user hasn't explicitly chosen
 *  on-device. Flags off ⇒ always whisper (production default until compliance). */
export function resolveEffectiveEngine(input: {
  choice: TranscriptionChoice | null;
  cloudEnabled: boolean;
}): EffectiveEngine {
  if (!input.cloudEnabled) return 'whisperOnDevice';
  if (input.choice === 'onDevice') return 'whisperOnDevice';
  return 'cloudAssemblyAI';
}

/** Just-in-time consent: prompt only before a first cloud upload with no prior consent. */
export function shouldPromptCloudConsent(input: {
  engine: EffectiveEngine;
  consentGrantedAt: number | null;
}): boolean {
  return input.engine === 'cloudAssemblyAI' && input.consentGrantedAt === null;
}
```

- [ ] **Step 4: GREEN** (`npx jest …`) then `npm run test:ci` (100% on the new file) then `npm run typecheck`.
- [ ] **Step 5: Commit** — `feat(transcription): preference state + effective-engine resolver`.

---

### Task 2: Preference store (AsyncStorage + synchronous in-memory cache)

**Files:**
- Create: `src/services/transcriptionPreference.ts`
- Modify: `package.json` (`collectCoverageFrom`) — exclude `src/services/transcriptionPreference.ts` (AsyncStorage glue) with a one-line note, matching how `appearancePreferences`-style async glue is handled. Keep ALL decision logic in Task 1's pure module.

**Interfaces — Produces:**
- `async function loadTranscriptionPreference(): Promise<TranscriptionPreference>` (reads storage, updates cache)
- `function cachedTranscriptionPreference(): TranscriptionPreference` (synchronous — for the hot recording path)
- `async function saveTranscriptionChoice(choice: TranscriptionChoice): Promise<void>`
- `async function saveCloudConsent(at: number): Promise<void>`

- [ ] **Step 1: Implement** (mirror `appearancePreferences.ts`; the cache is the only new idea)

```typescript
// src/services/transcriptionPreference.ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import {
  DEFAULT_TRANSCRIPTION_PREFERENCE,
  parseTranscriptionPreference,
  setChoice,
  grantConsent,
  type TranscriptionChoice,
  type TranscriptionPreference,
} from './transcriptionPreferenceState';

const KEY = 'goodparts:transcriptionPreference';

// Synchronous snapshot for getActiveTranscriber() (hot path, can't await). Hydrated
// by loadTranscriptionPreference() at app init and rewritten on every save.
let cache: TranscriptionPreference = { ...DEFAULT_TRANSCRIPTION_PREFERENCE };

export function cachedTranscriptionPreference(): TranscriptionPreference {
  return cache;
}

export async function loadTranscriptionPreference(): Promise<TranscriptionPreference> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    cache = raw ? parseTranscriptionPreference(JSON.parse(raw)) : { ...DEFAULT_TRANSCRIPTION_PREFERENCE };
  } catch (e) {
    Sentry.captureException(e, { tags: { flow: 'loadTranscriptionPreference' } });
    cache = { ...DEFAULT_TRANSCRIPTION_PREFERENCE };
  }
  return cache;
}

async function persist(next: TranscriptionPreference): Promise<void> {
  cache = next; // update the sync cache first so the hot path sees it immediately
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
}

export async function saveTranscriptionChoice(choice: TranscriptionChoice): Promise<void> {
  await persist(setChoice(cache, choice));
}

export async function saveCloudConsent(at: number): Promise<void> {
  await persist(grantConsent(cache, at));
}
```

- [ ] **Step 2: Verify** — `npm run typecheck` clean; `npm run test:ci` still passes with global threshold met (the new file is excluded; Task 1's logic is 100%). Report the exclusion.
- [ ] **Step 3: Commit** — `feat(transcription): AsyncStorage preference store with sync cache`.

---

### Task 3: Feed the choice into engine selection + hydrate at app init

**Files:**
- Modify: `src/services/transcription/registry.ts` (use `resolveEffectiveEngine` + the cached choice)
- Modify: `src/services/recording.ts` (`getActiveTranscriber()` already routes via `activeTranscriberId()`; ensure it reflects the cached choice)
- Modify: `app/_layout.tsx` (call `loadTranscriptionPreference()` during the existing init effect, alongside `initialize()`)

**Interfaces — Produces:** `activeTranscriberId()` now returns `cloudAssemblyAI` when cloud is enabled and the cached choice isn't `onDevice`; `whisperOnDevice` otherwise.

- [ ] **Step 1: Update registry** to compose the flag gate with the cached choice via the pure resolver

```typescript
// src/services/transcription/registry.ts (add)
import { resolveEffectiveEngine } from '../transcriptionPreferenceState';
import { cachedTranscriptionPreference } from '../transcriptionPreference';
// ...
export function activeTranscriberId(): TranscriberId {
  const engine = resolveEffectiveEngine({
    choice: cachedTranscriptionPreference().choice,
    cloudEnabled: cloudTranscriptionEnabled(),
  });
  return engine; // 'whisperOnDevice' | 'cloudAssemblyAI' are both TranscriberIds
}
```
Note: this changes `activeTranscriberId`'s signature (drops the `storedChoice` arg — the cache is the source of truth now). Update `registry.test.ts` and any caller. Keep `cloudTranscriptionEnabled()`. Update the tests so flags-off ⇒ whisper regardless of cached choice (mock/seed the cache).

- [ ] **Step 2: Hydrate at init** — in `app/_layout.tsx`'s existing `useEffect(() => { initialize(); … }, …)`, add `void loadTranscriptionPreference();` so the cache is populated before the first recording. (No await needed at the call site; the recording gate handles a not-yet-loaded cache as the default.)

- [ ] **Step 3: Verify** — `npm run typecheck`; `npm run test:ci` — flags-off path still whisper (assert), registry.ts 100%. Commit — `feat(transcription): select engine from the stored user choice`.

---

> **AMENDMENT 2026-07-24 — onboarding-primary consent (supersedes the worker-barrier design in Tasks 4–6 below).**
> Reasoning run (`/reasoning`, decision `e5475ad8`; pattern vault-note persisted) established: capture the engine
> choice + data-routing consent at ONBOARDING, not as a per-entry recording gate. Decisive reason — the ~148 MB
> on-device model can only be pre-provisioned correctly if the choice is known early (a recording-gate leaves a
> silent cloud default → 148 MB mid-record download on the first Private take, and no offline Private path). GDPR
> informed/granular/revocable consent is satisfiable at onboarding (genuine choice, unbundled, discloses
> what/where/retention, revocable in Settings). Net changes:
> - **Task 5 (onboarding)** = PRIMARY consent: picking *Cloud* stamps `cloudConsentGrantedAt` (via `saveCloudConsent`)
>   AND `choice='cloud'` and SKIPS the model download; picking *Private* sets `choice='onDevice'` and triggers the
>   existing whisper pre-warm.
> - **Task 6 (settings)** = switching to *Cloud* shows the disclosure + stamps consent; switching to *Private* kicks the download.
> - **Task 4 (this section)** = DOWNGRADED from a per-entry worker-barrier in `drainTranscriptions` to a lightweight
>   record-START safety-net modal in `RecordingProvider.beginRecord`, firing ONLY in the residual case (effective engine
>   cloud AND `cloudConsentGrantedAt == null` — e.g. pre-existing users when flags flip). Accept → `saveCloudConsent` →
>   record→cloud; Decline → `saveTranscriptionChoice('onDevice')` → record on-device. No changes to the hardened queue.
> Everything else (pure `shouldPromptCloudConsent`, the flags-off ⇒ whisper invariant, the modal component + its render
> test) is unchanged.

### Task 4: Just-in-time consent gate (helper + modal + recording-flow integration)

**Files:**
- Create: `src/components/recording/TranscriptionConsentModal.tsx` + `TranscriptionConsentModal.styles.ts`
- Modify: recording flow (`src/hooks/useRecordingFlow.ts` and/or `src/components/recording/RecordingProvider.tsx`) — before a cloud upload, consult `shouldPromptCloudConsent`; if true, show the modal and block the upload until resolved.
- Test: consent decision is already covered by Task 1's `shouldPromptCloudConsent`; add a component render test for the modal (accept/decline callbacks).

- [ ] **Step 1:** Modal component — presentational, props `{ visible, onAccept, onDecline }`, copy from spec §6 ("Your recording is sent securely off-device, transcribed, then deleted. Never used to train AI. Switch to Private mode anytime in Settings."). Follow existing modal/styles patterns in `src/components/`.
- [ ] **Step 2:** Flow integration — when the user finalizes a recording and the effective engine is cloud: if `shouldPromptCloudConsent({ engine, consentGrantedAt: cachedTranscriptionPreference().cloudConsentGrantedAt })`, present the modal.
  - **Accept:** `await saveCloudConsent(Date.now())` then proceed with the cloud transcribe.
  - **Decline:** transcribe THIS entry on-device (whisper) — do not change `choice`, do not re-loop the modal for this entry.
- [ ] **Step 3:** Component test (accept/decline fire callbacks). `npm run typecheck` + `npm run test:ci`. Commit — `feat(transcription): just-in-time cloud consent gate`.

---

### Task 5: Onboarding engine-select step

**Files:**
- Create: `src/components/onboarding/OnboardingTranscription.tsx`
- Modify: `app/onboarding.tsx` (insert the step) + `src/services/onboardingState.ts` step machine if it tracks a fixed step count.

- [ ] **Step 1:** Component — "How your words are transcribed": *Cloud (recommended)* (instant, no download) vs *Private / on-device* (never leaves device; ~148 MB model). On select → `await saveTranscriptionChoice(choice)` then `onNext`/`onComplete`.
- [ ] **Step 2:** Insert as a step in `app/onboarding.tsx` (e.g. after IFS intro / before permissions) and renumber the `step === n` chain; keep completion non-blocking.
- [ ] **Step 3:** `npm run typecheck` + `npm run test:ci`. Commit — `feat(onboarding): transcription engine-select step`.

---

### Task 6: Settings row to switch engines

**Files:**
- Create: `app/settings/transcription.tsx` (sub-screen) + Modify `src/components/settings/settingsConfig.ts` (add the row) + `app/_layout.tsx` Stack (register the route, like the other `settings/*` screens).

- [ ] **Step 1:** Add a `SettingsRowConfig` entry (icon, title "Transcription", subtitle showing the current choice via `resolveRow` dynamic enrichment reading `cachedTranscriptionPreference()`).
- [ ] **Step 2:** Sub-screen with the two options; selecting persists via `saveTranscriptionChoice`; switching to on-device kicks the whisper download flow (reuse `useWhisperModelPreparation`); switching to cloud will re-prompt consent on next upload if not yet granted.
- [ ] **Step 3:** Register `<Stack.Screen name="settings/transcription" … />`. `npm run typecheck` + `npm run test:ci`. Commit — `feat(settings): transcription engine toggle`.

---

### Task 7: Offline queue-until-online (spec §9.5)

**Files:**
- Create: `src/services/transcriptionOfflineState.ts` (pure: `shouldQueueForLater({ engine, online }): boolean`) + test.
- Modify: recording flow — when the effective engine is cloud and `useNetworkStatus()` is offline, enqueue the entry as pending-transcription instead of uploading; retry when connectivity returns. Card copy: "Saved. We'll transcribe this when you're back online."

- [ ] **Step 1:** Pure helper + tests — `shouldQueueForLater({ engine: 'cloudAssemblyAI', online: false }) === true`; whisper or online ⇒ false. 100% covered.
- [ ] **Step 2:** Flow integration — on cloud + offline: capture the WAV, mark the job pending, surface the card copy, and retry the cloud transcribe on reconnect (reuse the existing pending/queue machinery). App-private WAV; delete after a successful transcript; do NOT auto-switch to on-device.
- [ ] **Step 3:** `npm run typecheck` + `npm run test:ci`. Commit — `feat(transcription): queue cloud entries when offline, retry on reconnect`.

---

### Task 8: Privacy copy rewrite

**Files:** Modify the mic/onboarding copy sources (search for the "your voice stays on-device / never stored in the cloud" strings — likely `src/components/onboarding/*` + permission copy + `src/components/paywallCopy.ts`-style copy modules).

- [ ] **Step 1:** Reframe the false "never leaves your device" line around the on-device *option*; add the no-training promise; note on-device works offline (spec §8/§9.5). Where copy lives in a tested `.ts` constants module, update its snapshot/asserted tests.
- [ ] **Step 2:** `npm run typecheck` + `npm run test:ci`. Commit — `docs(copy): reframe transcription privacy copy for cloud default`.

---

## Manual verification (after all tasks, needs flags ON in a dev build)

- [ ] Flags OFF (default): everything resolves to on-device whisper — **zero behavior change** (the compliance-safety invariant).
- [ ] Flags ON, onboarding → pick Cloud → record → consent modal → Accept → cloud transcribes; second entry skips the modal.
- [ ] Pick Private → whisper downloads → on-device transcribes; Settings switch both ways.
- [ ] Decline consent → that entry transcribes on-device; choice unchanged.
- [ ] Cloud + airplane mode → entry saved "will transcribe when back online" → re-enable network → auto-transcribes; local WAV deleted after.

## Out of scope (do NOT build here)

- App Privacy label re-file, BAA, privacy policy, PHI legal call (ops/legal — the flag-flip gate).
- Phase-2 carried follow-ups (async+webhook poll, `transcribeWithWhisper` tightening).
- iOS 26 SpeechAnalyzer native module.

## Self-Review

- **Spec coverage:** §3 units → Tasks 1-2; §5 resolver → Task 1/3; §6 consent → Task 4; §7 UI → Tasks 5-6; §8 copy → Task 8; §9.5 offline → Task 7; §2 compliance-gated activation → Global Constraints + Task 1/3 flags-off invariant. ✓
- **Placeholders:** UI/glue tasks (4,5,6,8) describe structure + integration points + reference the pattern files rather than reproducing full RN component code — deliberate for a plan of this size where those components follow established repo patterns; all pure-logic tasks (1,7) carry complete code + tests. Implementers must follow the named pattern files. ✓
- **Type consistency:** `TranscriptionChoice`, `TranscriptionPreference`, `EffectiveEngine`, `resolveEffectiveEngine`, `shouldPromptCloudConsent`, `cachedTranscriptionPreference` are used identically across tasks; `activeTranscriberId()` signature change (drop `storedChoice`) is called out in Task 3 with its caller/test updates. ✓
