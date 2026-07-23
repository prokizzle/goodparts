# Transcriber Port Abstraction (Phase 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Introduce a swappable `Transcriber` port with on-device Whisper as its only implementation, routing all transcription/prepare/readiness through it — with **zero behavior change** — so the cloud engine (Phase 2) slots in behind the same interface.

**Architecture:** A new `src/services/transcription/` module defines the `Transcriber` interface (`types.ts`, type-only) and a pure engine selector (`transcriberConfig.ts`, 100% unit-tested). `recording.ts` gains a `whisperTranscriber` object literal that wraps its existing (concurrency-hardened) internals verbatim, plus a `getActiveTranscriber()` accessor. The three public engine exports and the single `ctx.transcribe(...)` leaf are rewired to delegate through the port. No consumer (hook/screen) changes; no logic moves except the transcribe leaf, which is relocated verbatim.

**Tech Stack:** Expo SDK 57, React Native 0.86, TypeScript 6, `whisper.rn`, Jest (jest-expo preset).

## Global Constraints

- **Zero behavior change.** This is a pure refactor. The full existing test suite (`npm run test:ci`) MUST stay green with no test edits other than the new tests this plan adds, and `npm run typecheck` MUST stay clean.
- **Coverage:** `coverageThreshold` is 100% on collected `.ts` files. `src/services/recording.ts` is **excluded** from coverage (`collectCoverageFrom` in `package.json`); `src/services/transcription/*.ts` is **collected**, so every new non-recording `.ts` file needs 100% branch/line/function/statement coverage.
- **Do not touch** `src/services/recording.ts` public export **signatures** — `isWhisperModelDownloaded()`, `prefetchWhisperModel(onDownloadProgress?)`, `releaseWhisper()`. Their consumers (`useWhisperModelPreparation.ts`, `useOnboardingFlow.ts`, `useRecordingFlow.ts`, `app/(tabs)/journal.tsx`) must compile unchanged.
- **`type`-only files carry no coverage obligation** (they compile to nothing). Keep `types.ts` type-only — put any runtime constant in `transcriberConfig.ts` where it is tested.
- TypeScript: no `any`; explicit types on exported functions; `interface` for object shapes, `type` for unions (per repo `rules/typescript/coding-style.md`).
- Tests live in `__tests__/**/*.test.ts`; AAA structure; descriptive `it(...)` names.

---

### Task 1: The `Transcriber` port type

**Files:**
- Create: `src/services/transcription/types.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `type TranscriberId = 'whisperOnDevice' | 'cloudAssemblyAI' | 'speechAnalyzerOnDevice'`; `interface TranscribeOptions { language: string }`; `interface Transcriber { readonly id: TranscriberId; isReady(): Promise<boolean>; prepare(onProgress?: (fraction: number) => void): Promise<void>; transcribe(wavUri: string, opts: TranscribeOptions): Promise<string>; release(): void }`.

- [ ] **Step 1: Write the type-only port**

```typescript
// src/services/transcription/types.ts

// The engines the app can transcribe with. Phase 1 implements only
// 'whisperOnDevice'; the other two are declared so the selector and future
// impls share one id space (see docs/transcription-redesign.md).
export type TranscriberId =
  | 'whisperOnDevice'
  | 'cloudAssemblyAI'
  | 'speechAnalyzerOnDevice';

export interface TranscribeOptions {
  /** BCP-47-ish language hint, e.g. 'en'. */
  language: string;
}

/**
 * A swappable speech-to-text engine. Every engine (on-device Whisper today,
 * cloud AssemblyAI next) satisfies this port; callers never branch on the engine.
 */
export interface Transcriber {
  readonly id: TranscriberId;
  /** True when the engine can transcribe immediately (nothing left to download/init). */
  isReady(): Promise<boolean>;
  /** One-time warm-up. Whisper: download (~148 MB) + init; cloud: a no-op. Reports
   *  download progress as a 0..1 fraction when applicable. */
  prepare(onProgress?: (fraction: number) => void): Promise<void>;
  /** Transcribe a COMPLETED WAV file, returning the cleaned transcript text. */
  transcribe(wavUri: string, opts: TranscribeOptions): Promise<string>;
  /** Drop any in-memory engine handle (Whisper: free the native context). */
  release(): void;
}
```

- [ ] **Step 2: Verify it type-checks**

Run: `npm run typecheck`
Expected: clean (no output). A type-only file adds no coverage obligation.

- [ ] **Step 3: Commit**

```bash
git add src/services/transcription/types.ts
git commit -m "feat(transcription): add Transcriber port type"
```

---

### Task 2: Pure engine selector (`resolveTranscriberId`)

**Files:**
- Create: `src/services/transcription/transcriberConfig.ts`
- Test: `src/services/transcription/__tests__/transcriberConfig.test.ts`

**Interfaces:**
- Consumes: `TranscriberId` from `./types`.
- Produces: `const TRANSCRIBER_IDS: readonly TranscriberId[]`; `const DEFAULT_TRANSCRIBER_ID: TranscriberId`; `function resolveTranscriberId(storedChoice: string | null | undefined, available?: readonly TranscriberId[]): TranscriberId`.

- [ ] **Step 1: Write the failing test**

```typescript
// src/services/transcription/__tests__/transcriberConfig.test.ts
import {
  TRANSCRIBER_IDS,
  DEFAULT_TRANSCRIBER_ID,
  resolveTranscriberId,
} from '../transcriberConfig';

describe('transcriber id constants', () => {
  it('defaults to on-device whisper in Phase 1', () => {
    expect(DEFAULT_TRANSCRIBER_ID).toBe('whisperOnDevice');
  });

  it('lists every known engine id', () => {
    expect(TRANSCRIBER_IDS).toContain('whisperOnDevice');
    expect(TRANSCRIBER_IDS).toContain('cloudAssemblyAI');
    expect(TRANSCRIBER_IDS).toContain('speechAnalyzerOnDevice');
  });

  it('keeps the default within the known id set', () => {
    expect(TRANSCRIBER_IDS).toContain(DEFAULT_TRANSCRIBER_ID);
  });
});

describe('resolveTranscriberId', () => {
  it('returns the default when there is no stored choice', () => {
    expect(resolveTranscriberId(null)).toBe('whisperOnDevice');
    expect(resolveTranscriberId(undefined)).toBe('whisperOnDevice');
  });

  it('honours a stored choice that is currently available', () => {
    expect(resolveTranscriberId('whisperOnDevice')).toBe('whisperOnDevice');
  });

  it('falls back to the default when the stored choice is not yet built', () => {
    // Phase 1 only builds whisper, so a stale "cloud" preference must not select it.
    expect(resolveTranscriberId('cloudAssemblyAI')).toBe('whisperOnDevice');
  });

  it('falls back to the default for an unrecognized value', () => {
    expect(resolveTranscriberId('totally-bogus')).toBe('whisperOnDevice');
  });

  it('honours a stored choice when it is explicitly listed as available (future)', () => {
    expect(
      resolveTranscriberId('cloudAssemblyAI', ['whisperOnDevice', 'cloudAssemblyAI']),
    ).toBe('cloudAssemblyAI');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/services/transcription/__tests__/transcriberConfig.test.ts`
Expected: FAIL — "Cannot find module '../transcriberConfig'".

- [ ] **Step 3: Write minimal implementation**

```typescript
// src/services/transcription/transcriberConfig.ts
import type { TranscriberId } from './types';

/** Every engine id the app knows about (built or not). */
export const TRANSCRIBER_IDS: readonly TranscriberId[] = [
  'whisperOnDevice',
  'cloudAssemblyAI',
  'speechAnalyzerOnDevice',
];

/** Engine used when the user has expressed no preference. Phase 1: on-device
 *  whisper (unchanged behavior). A later phase flips this to 'cloudAssemblyAI'. */
export const DEFAULT_TRANSCRIBER_ID: TranscriberId = 'whisperOnDevice';

/**
 * Resolve which engine to use from an optional stored user choice. `available`
 * gates ids that aren't implemented yet, so a stale stored preference can never
 * select a non-existent engine — it falls back to the default. Phase 1 passes
 * only ['whisperOnDevice'] as available (the default in the signature).
 */
export function resolveTranscriberId(
  storedChoice: string | null | undefined,
  available: readonly TranscriberId[] = ['whisperOnDevice'],
): TranscriberId {
  if (storedChoice && (available as readonly string[]).includes(storedChoice)) {
    return storedChoice as TranscriberId;
  }
  return DEFAULT_TRANSCRIBER_ID;
}
```

- [ ] **Step 4: Run test to verify it passes + coverage**

Run: `npx jest src/services/transcription/__tests__/transcriberConfig.test.ts`
Expected: PASS.
Run: `npm run test:ci`
Expected: PASS, and `transcriberConfig.ts` shows 100% in the coverage table; global 100% threshold met.

- [ ] **Step 5: Commit**

```bash
git add src/services/transcription/transcriberConfig.ts src/services/transcription/__tests__/transcriberConfig.test.ts
git commit -m "feat(transcription): add pure engine selector (resolveTranscriberId)"
```

---

### Task 3: Wrap Whisper internals in the port and delegate through it (`recording.ts`)

This is a behavior-preserving refactor of the coverage-excluded native-glue file. Its "test" is the **unchanged** full suite passing plus a clean typecheck — that is the no-behavior-change proof.

**Files:**
- Modify: `src/services/recording.ts` (imports; new `whisperTranscriber` + `getActiveTranscriber`; relocate the transcribe leaf; rewire `prefetchWhisperModel`, `releaseWhisper`; route the recording loop's transcribe call through the port)

**Interfaces:**
- Consumes: `Transcriber`, `TranscribeOptions` from `./transcription/types`; `resolveTranscriberId` from `./transcription/transcriberConfig`; existing internals `isWhisperModelDownloaded`, `ensureContext`, `extractTranscription`, and the module-level `context` variable.
- Produces: unchanged public exports (`isWhisperModelDownloaded`, `prefetchWhisperModel`, `releaseWhisper`, `startRecording`, `stopRecording`, `configureTranscription`, `retryTranscription`, `discardTranscription`) — signatures identical.

- [ ] **Step 1: Add the imports**

At the top of `src/services/recording.ts`, alongside the existing `./recordingUtils` import, add:

```typescript
import type { Transcriber, TranscribeOptions } from './transcription/types';
import { resolveTranscriberId } from './transcription/transcriberConfig';
```

- [ ] **Step 2: Relocate the transcribe leaf into a named function**

Find the existing transcribe leaf in `recording.ts` — the code (near line 1055) that does `const handle = ctx.transcribe(wavUri, { language: 'en' });` after an `ensureContext()` and then resolves it through `extractTranscription(...)`. Extract that leaf **verbatim** into a standalone async function. Do not change its timeout/abort/single-flight semantics — only move the bytes:

```typescript
// Whisper transcription leaf. Body moved verbatim from the former inline
// transcribe path (ensureContext -> ctx.transcribe -> extractTranscription).
async function transcribeWithWhisper(
  wavUri: string,
  opts: TranscribeOptions,
): Promise<string> {
  const ctx = await ensureContext();
  const handle = ctx.transcribe(wavUri, { language: opts.language });
  // ...preserve the EXACT existing timeout/stop/await + extractTranscription logic
  // that surrounded the original ctx.transcribe(...) call; return the cleaned string.
  const res = await handle.promise;
  return extractTranscription(res);
}
```

Replace the original inline transcribe body at its call site with a call to the port (Step 4). If the original leaf had timeout/`handle.stop()` handling, keep that handling **inside** `transcribeWithWhisper` unchanged.

- [ ] **Step 3: Define the whisper adapter + active-transcriber accessor**

Add below the leaf:

```typescript
// The on-device Whisper engine as a Transcriber. Wraps existing internals; no
// logic change. Phase 2 adds a sibling cloud impl and getActiveTranscriber()
// selects between them.
const whisperTranscriber: Transcriber = {
  id: 'whisperOnDevice',
  isReady: isWhisperModelDownloaded,
  prepare: async (onProgress) => {
    await ensureContext(onProgress);
  },
  transcribe: transcribeWithWhisper,
  release: () => {
    context = null;
  },
};

// Phase 1: whisper is the only implemented engine, so the selector always
// resolves to it. Phase 3 threads the user's stored choice in as the first arg.
function getActiveTranscriber(): Transcriber {
  const id = resolveTranscriberId(null, ['whisperOnDevice']);
  switch (id) {
    case 'whisperOnDevice':
    default:
      return whisperTranscriber;
  }
}
```

- [ ] **Step 4: Rewire the public engine exports + the recording-loop transcribe call to delegate**

Change `prefetchWhisperModel` and `releaseWhisper` to delegate (keep signatures):

```typescript
export async function prefetchWhisperModel(
  onDownloadProgress?: (fraction: number) => void,
): Promise<void> {
  await getActiveTranscriber().prepare(onDownloadProgress);
}

export function releaseWhisper(): void {
  getActiveTranscriber().release();
}
```

Leave `isWhisperModelDownloaded` as-is (the adapter references it). At the recording loop's transcription call site (where the relocated leaf used to run inline), call the port:

```typescript
const text = await getActiveTranscriber().transcribe(wavUri, { language: 'en' });
```

- [ ] **Step 5: Typecheck**

Run: `npm run typecheck`
Expected: clean. Fix any type errors (e.g. ensure `ensureContext`'s optional-arg call in `prepare` matches its signature).

- [ ] **Step 6: Run the full suite — the no-behavior-change proof**

Run: `npm run test:ci`
Expected: PASS — **781 tests** (the count before this plan), no test edits beyond Task 2's new file, global 100% coverage threshold still met (recording.ts remains excluded; `transcription/*` at 100%).

- [ ] **Step 7: Commit**

```bash
git add src/services/recording.ts
git commit -m "refactor(transcription): route recording through the Transcriber port (whisper impl)"
```

---

### Task 4: Guard the seam — assert the active engine is whisper and the adapter conforms

Locks the Phase-1 invariant (whisper is the active engine) so a later change can't silently swap the default before the cloud impl + privacy work land.

**Files:**
- Create: `src/services/transcription/registry.ts`
- Test: `src/services/transcription/__tests__/registry.test.ts`

**Interfaces:**
- Consumes: `TranscriberId` from `./types`; `resolveTranscriberId`, `DEFAULT_TRANSCRIBER_ID` from `./transcriberConfig`.
- Produces: `function activeTranscriberId(storedChoice?: string | null): TranscriberId` — the single source of truth for which engine id is active, shared by `recording.ts`'s `getActiveTranscriber()` and any settings UI.

- [ ] **Step 1: Write the failing test**

```typescript
// src/services/transcription/__tests__/registry.test.ts
import { activeTranscriberId } from '../registry';

describe('activeTranscriberId', () => {
  it('is on-device whisper in Phase 1 with no stored choice', () => {
    expect(activeTranscriberId()).toBe('whisperOnDevice');
    expect(activeTranscriberId(null)).toBe('whisperOnDevice');
  });

  it('ignores a stored cloud choice until that engine is built', () => {
    expect(activeTranscriberId('cloudAssemblyAI')).toBe('whisperOnDevice');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/services/transcription/__tests__/registry.test.ts`
Expected: FAIL — "Cannot find module '../registry'".

- [ ] **Step 3: Write minimal implementation**

```typescript
// src/services/transcription/registry.ts
import type { TranscriberId } from './types';
import { resolveTranscriberId } from './transcriberConfig';

/** Engines whose implementation exists TODAY. Phase 2 adds 'cloudAssemblyAI'. */
const IMPLEMENTED: readonly TranscriberId[] = ['whisperOnDevice'];

/** The active engine id given an optional stored user choice — the one place
 *  that decides which engine runs, gated by what is actually implemented. */
export function activeTranscriberId(storedChoice?: string | null): TranscriberId {
  return resolveTranscriberId(storedChoice, IMPLEMENTED);
}
```

- [ ] **Step 4: Point `recording.ts` at the shared source of truth**

In `src/services/recording.ts`, replace the inline `resolveTranscriberId(null, ['whisperOnDevice'])` in `getActiveTranscriber()` with the registry helper, and drop the now-unused direct `resolveTranscriberId` import:

```typescript
import { activeTranscriberId } from './transcription/registry';
// ...
function getActiveTranscriber(): Transcriber {
  switch (activeTranscriberId()) {
    case 'whisperOnDevice':
    default:
      return whisperTranscriber;
  }
}
```

- [ ] **Step 5: Run tests + typecheck**

Run: `npm run typecheck` → clean.
Run: `npm run test:ci`
Expected: PASS; `registry.ts` + `transcriberConfig.ts` at 100%; global threshold met.

- [ ] **Step 6: Commit**

```bash
git add src/services/transcription/registry.ts src/services/transcription/__tests__/registry.test.ts src/services/recording.ts
git commit -m "feat(transcription): single source of truth for the active engine id"
```

---

## Device smoke test (manual, after Task 4)

Automated tests prove no behavior change at the unit level; confirm the native path on a dev client (whisper.rn is a native module — not Expo Go):

- [ ] `eas build --profile development` (or existing dev client), launch on device.
- [ ] Fresh install → onboarding warms the model (progress shows) → record a short entry → verify it transcribes (proves `prepare()` + `transcribe()` delegate correctly).
- [ ] Kill + relaunch with the model already downloaded → record → transcribes with no download (proves `isReady()`/`prepare()` short-circuit).

## Out of scope (later phases — see docs/transcription-redesign.md)

- `cloudAssemblyAI` Transcriber impl + the `transcribe` Supabase Edge Function (Phase 2).
- Onboarding engine-select step + Settings toggle + the stored-choice wiring into `activeTranscriberId(storedChoice)` (Phase 3).
- Privacy label / consent / copy changes (Phase 4, hard gate before cloud ships).
- On-device download-UI redesign (Phase 5); iOS 26 SpeechAnalyzer native module (Phase 6).

## Self-Review

- **Spec coverage:** Phase 1 in the redesign doc = "Provider abstraction behind current whisper.rn (no behavior change) + tests." Task 1 (port type) + Task 2 (selector, tested) + Task 3 (whisper wrapped + delegated) + Task 4 (single source of truth, tested) cover it. Consumers untouched (Global Constraints). ✓
- **Placeholders:** Task 3 Step 2 necessarily references "the existing timeout/stop/await logic" because that code lives in the concurrency-hardened file and must be moved verbatim, not rewritten — the instruction is "move bytes, change nothing," which is the correct directive for a behavior-preserving relocation. All new-file code is complete. ✓
- **Type consistency:** `Transcriber`, `TranscribeOptions`, `TranscriberId` used identically across tasks; `resolveTranscriberId(storedChoice, available?)` and `activeTranscriberId(storedChoice?)` signatures match their definitions and call sites. ✓
