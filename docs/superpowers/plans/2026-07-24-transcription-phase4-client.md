# Transcription Phase 4 — Client Implementation Plan (goodparts)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.
> **TARGET REPO:** `goodparts`. Spec: `docs/superpowers/specs/2026-07-24-transcription-phase4-long-audio-async-design.md`.
> **DEPENDS ON** the backend plan `2026-07-24-transcription-phase4-backend.md` (Tasks B1–B3: the `transcribing` status, the `entry-audio` bucket, and `submit_audio_entry`). This plan is testable in isolation (unit tests), but end-to-end execution requires the backend deployed.

**Goal:** For long cloud recordings (≥ threshold), upload the WAV to Storage and admit an audio-first entry via `submit_audio_entry`, then track it through a new `transcribing` pipeline stage via Realtime — instead of transcribing synchronously in-app.

**Architecture:** A pure selector picks sync (short) vs async (long) for cloud takes. The async path reuses the durable transcription queue: its per-job action uploads the WAV to Storage and calls `submit_audio_entry`, then resolves the pending card so the entry's own Realtime pipeline card takes over. The pipeline UI gains a `transcribing` stage before `cleaning`.

**Tech Stack:** Expo SDK 57, RN 0.86, TS 6, Zustand, Supabase JS (Storage + RPC + Realtime), Jest.

## Global Constraints

- **Flag-gated:** the async path is reached only when the effective engine is cloud, which requires `cloudTranscriptionEnabled()`. Flags OFF ⇒ whisper ⇒ neither cloud path runs. Assert it in the selector test.
- **Coverage:** 100% on collected `.ts`. New pure logic (`asyncTranscriptionState.ts`) is collected + 100%-tested. RN/AsyncStorage/Supabase glue (`recording.ts`, `journalStore.ts`, `supabase/journal.ts`) is already in the `collectCoverageFrom` exclusion list — keep decision logic in the pure module.
- **Follow existing patterns:** pure module mirrors `transcriptionOfflineState.ts`; the Supabase RPC wrapper mirrors `submitEntry` in `src/supabase/journal.ts`; pipeline wiring mirrors the existing `ENTRY_STAGES`/`STATUS_TO_STATE` entries.
- **TypeScript:** no `any`; `interface` for shapes, `type` for unions.

---

### Task 1: Path selector (pure) + threshold

**Files:**
- Create: `src/services/transcription/asyncTranscriptionState.ts`
- Test: `src/services/transcription/__tests__/asyncTranscriptionState.test.ts`

**Interfaces — Produces:**
- `const ASYNC_TRANSCRIPTION_THRESHOLD_SEC: number` (default 180).
- `function shouldUseAsyncTranscription(input: { engine: 'whisperOnDevice' | 'cloudAssemblyAI'; durationSec: number }): boolean`.

- [ ] **Step 1: Write the failing test**

```typescript
// src/services/transcription/__tests__/asyncTranscriptionState.test.ts
import {
  ASYNC_TRANSCRIPTION_THRESHOLD_SEC,
  shouldUseAsyncTranscription,
} from '../asyncTranscriptionState';

describe('ASYNC_TRANSCRIPTION_THRESHOLD_SEC', () => {
  it('is a positive number of seconds', () => {
    expect(ASYNC_TRANSCRIPTION_THRESHOLD_SEC).toBeGreaterThan(0);
  });
});

describe('shouldUseAsyncTranscription', () => {
  const T = ASYNC_TRANSCRIPTION_THRESHOLD_SEC;

  it('is async for a long cloud take (>= threshold)', () => {
    expect(shouldUseAsyncTranscription({ engine: 'cloudAssemblyAI', durationSec: T })).toBe(true);
    expect(shouldUseAsyncTranscription({ engine: 'cloudAssemblyAI', durationSec: T + 1 })).toBe(true);
  });

  it('is sync for a short cloud take (< threshold)', () => {
    expect(shouldUseAsyncTranscription({ engine: 'cloudAssemblyAI', durationSec: T - 1 })).toBe(false);
    expect(shouldUseAsyncTranscription({ engine: 'cloudAssemblyAI', durationSec: 0 })).toBe(false);
  });

  it('is never async for the on-device engine, regardless of length', () => {
    expect(shouldUseAsyncTranscription({ engine: 'whisperOnDevice', durationSec: T + 100 })).toBe(false);
    expect(shouldUseAsyncTranscription({ engine: 'whisperOnDevice', durationSec: 1 })).toBe(false);
  });
});
```

- [ ] **Step 2: Run → RED** — `npx jest src/services/transcription/__tests__/asyncTranscriptionState.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 3: Implement**

```typescript
// src/services/transcription/asyncTranscriptionState.ts
import type { EffectiveEngine } from '../transcriptionPreferenceState';

/**
 * Above this recording length, a cloud take is transcribed via the async
 * Storage + worker + webhook path instead of the synchronous `transcribe` Edge
 * Function (whose ~114 s in-request poll can't wait for long audio). Tunable;
 * chosen to keep short takes inside the sync budget with margin — validate against
 * real AssemblyAI latency before flipping the flags.
 */
export const ASYNC_TRANSCRIPTION_THRESHOLD_SEC = 180;

/** Cloud takes at/above the threshold go async; on-device whisper never does. */
export function shouldUseAsyncTranscription(input: {
  engine: EffectiveEngine;
  durationSec: number;
}): boolean {
  return input.engine === 'cloudAssemblyAI' && input.durationSec >= ASYNC_TRANSCRIPTION_THRESHOLD_SEC;
}
```

- [ ] **Step 4: GREEN** — `npx jest …` then `npm run test:ci` (100% on the new file) then `npm run typecheck`.
- [ ] **Step 5: Commit** — `feat(transcription): async-path selector (long cloud takes)`.

---

### Task 2: Storage upload + `submitAudioEntry` RPC wrapper

**Files:**
- Modify: `src/supabase/journal.ts` (add `submitAudioEntry` + `uploadEntryAudio`)

**Interfaces — Consumes:** the backend `submit_audio_entry` RPC + `entry-audio` bucket (backend B2/B3), the `supabase` client + `ensureSupabaseAuth` (existing `src/supabase/config.ts`).
**Interfaces — Produces:**
- `async function uploadEntryAudio(uid: string, jobId: string, bytes: Uint8Array): Promise<string>` → returns the storage path `${uid}/${jobId}.wav`.
- `async function submitAudioEntry(storagePath: string, audioDuration?: number, promptId?: string | null): Promise<string>` → returns the new `entry_id`.

- [ ] **Step 1: Implement** (mirror the existing `submitEntry`, which does `supabase.rpc('submit_entry', { p_transcript, p_audio_duration, p_prompt_id })`)

```typescript
// src/supabase/journal.ts (add)
/** Upload a recording's WAV to the private entry-audio bucket; returns the object path. */
export async function uploadEntryAudio(
  uid: string,
  jobId: string,
  bytes: Uint8Array,
): Promise<string> {
  await ensureSupabaseAuth();
  const path = `${uid}/${jobId}.wav`;
  const { error } = await supabase.storage
    .from('entry-audio')
    .upload(path, bytes as unknown as ArrayBuffer, {
      contentType: 'audio/wav',
      upsert: true,
    });
  if (error) throw new Error(error.message, { cause: error });
  return path;
}

/** Admit an audio-first entry (server transcribes it async). Returns the entry id. */
export async function submitAudioEntry(
  storagePath: string,
  audioDuration?: number,
  promptId?: string | null,
): Promise<string> {
  await ensureSupabaseAuth();
  const { data, error } = await supabase.rpc('submit_audio_entry', {
    p_storage_path: storagePath,
    p_audio_duration: audioDuration ?? null,
    p_prompt_id: promptId ?? null,
  });
  if (error) throw new Error(error.message, { cause: error });
  if (typeof data !== 'string') {
    throw new Error('submit_audio_entry returned no entry id');
  }
  return data;
}
```
Note: match the exact `submitEntry` implementation shape in the same file (auth call, error wrapping, id validation) — copy its idioms so the two read identically. `src/supabase/journal.ts` is coverage-excluded.

- [ ] **Step 2: Verify** — `npm run typecheck` clean. **Commit** — `feat(supabase): uploadEntryAudio + submitAudioEntry`.

---

### Task 3: Fork the durable-queue job — async upload+submit for long cloud takes

**Files:**
- Modify: `src/services/recording.ts` (durable-queue drain action; the WAV write already exists)
- Modify: `src/store/journalStore.ts` (a store action `submitAudioEntry` mirroring `addEntry`, wired through `configureTranscription`/`useRecordingFlow` like the existing callbacks)

**Interfaces — Consumes:** `shouldUseAsyncTranscription` (C1), `activeTranscriberId()` (registry), `uploadEntryAudio`/`submitAudioEntry` (C2), the durable queue + `getUid()`.
**Interfaces — Produces:** on a long cloud take, `drainTranscriptions` uploads the WAV + admits an audio entry instead of transcribing locally, then resolves the pending card and hands off to the entry's Realtime pipeline.

- [ ] **Step 1: In `drainTranscriptions`**, before the existing `transcriber.transcribe(...)`, branch on the pure selector. `recording.ts` is coverage-excluded; keep the *decision* in C1's pure helper:

```typescript
// src/services/recording.ts (inside the drain loop, after resolving `transcriber`)
if (
  shouldUseAsyncTranscription({
    engine: transcriber.id as 'whisperOnDevice' | 'cloudAssemblyAI',
    durationSec: job.durationSec,
  })
) {
  // Long cloud take: upload + admit an audio-first entry; the server transcribes
  // via AssemblyAI and the transcript arrives through the entry's Realtime pipeline.
  const uid = requireUid();                          // the authed Supabase uid
  const bytes = await readWavBytes(job.wavUri);      // existing base64->bytes path
  const path = await uploadEntryAudio(uid, job.jobId, bytes);
  await submitAudioEntry(path, job.durationSec, job.promptId);
  // Handoff: the entry now exists in 'transcribing' and is Realtime-tracked. Drop
  // the pending card + the local WAV exactly like a successful transcribe.
  notifyTranscribedHandoff(job.jobId);               // resolve the pending card
  queueState = complete(queueState, job.jobId);
  await persistRemoveJob(job.jobId);
  await deleteWav(job.wavUri);
  continue;
}
```
Reuse the existing WAV-read (`FileSystem.readAsStringAsync` + `base64ToBytes`, as `cloudAssemblyAI.ts` does) for `readWavBytes`. `notifyTranscribedHandoff` resolves the pending card without a local transcript — it calls the store's `resolvePendingTranscription(jobId)` (the entry's own pipeline card replaces it). On upload/RPC failure the surrounding try/catch already retains the WAV + persisted job → the existing failed-card/retry path.

- [ ] **Step 2: Store wiring** — add a `submitAudioEntry` store action in `journalStore.ts` (Supabase branch calls `sb.submitAudioEntry`, then `watchPipeline(entryId)` so the new `transcribing` entry is Realtime-tracked and `loadAll()` picks it up), mirroring how `addEntry` triggers `watchPipeline`. `journalStore.ts` is coverage-excluded.

- [ ] **Step 3: Verify** — `npm run typecheck`; `npm run test:ci` (flags-off path unchanged — assert on-device still transcribes locally). **Commit** — `feat(transcription): upload+submit long cloud takes via the durable queue`.

---

### Task 4: Optimistic `transcribing` placeholder

**Files:**
- Modify: `src/store/journalStore.ts` (the optimistic entry placeholder)

**Interfaces — Produces:** when `submitAudioEntry` returns before `loadAll` sees the row, insert an optimistic entry placeholder in status `transcribing` (today `addEntry` hardcodes `received`).

- [ ] **Step 1:** In the `submitAudioEntry` store action, when the just-admitted entry isn't in the reloaded list, insert an optimistic placeholder `{ id: entryId, status: 'transcribing', transcript: '', audioDuration, promptId, createdAt }` — mirror the existing `received` placeholder in `addEntry` (`journalStore.ts:355-362`), changing the seed status to `transcribing`. Coverage-excluded.

- [ ] **Step 2: Verify** — `npm run typecheck`; `npm run test:ci`. **Commit** — `feat(transcription): optimistic transcribing placeholder for audio entries`.

---

### Task 5: Pipeline wiring — render a `transcribing` stage

**Files:**
- Modify: `src/data/pipeline.ts` (`ENTRY_STAGES` — add `transcribing` first)
- Modify: `src/data/pipelineUtils.ts` (`STATUS_TO_STATE` + `STATUS_BASELINE_FRACTION`)
- Modify: `src/store/journalStore.ts` (`watchPipeline`'s local `stages` map — add `transcribing`)
- Test: `src/data/__tests__/pipelineUtils.test.ts` (update), `src/data/__tests__/pipeline.test.ts` (update if it asserts stage counts)

**Interfaces — Produces:** status `transcribing` maps to a `'running'` job state with a low baseline fraction and a leading pipeline stage, so an audio entry's card shows "Transcribing" before "cleaning" instead of being treated as drift and flipped to `failed`.

- [ ] **Step 1: Add the stage** to `ENTRY_STAGES` (`src/data/pipeline.ts`), as the new first element (before `received`):

```typescript
  { key: 'transcribing',      gentle: 'Transcribing',         tech: 'AssemblyAI · async',                            fn: 'transcribeAudio',   icon: 'feather',  tone: '#8a9385', sub: ['Uploading audio', 'Transcribing in the cloud'] },
```

- [ ] **Step 2: Extend the maps** (`src/data/pipelineUtils.ts`):

```typescript
export const STATUS_TO_STATE: Record<string, JobState> = {
  transcribing: 'running',   // NEW — first
  received: 'running',
  // …unchanged…
};

export const STATUS_BASELINE_FRACTION: Record<string, number> = {
  transcribing: 0.02,        // NEW — before received
  received: 0.05,
  // …unchanged…
};
```

- [ ] **Step 3: Extend `watchPipeline`'s local `stages` map** (`src/store/journalStore.ts:600-610`) — add a `transcribing` entry mirroring its `received` entry's `{ fraction, displayName }` shape (fraction `0.02`, displayName `'Transcribing'`), so `apply` records live progress instead of early-returning. Coverage-excluded.

- [ ] **Step 4: Update the tests** (`src/data/__tests__/pipelineUtils.test.ts`): add
```typescript
  it('maps transcribing to a running state with a live listener', () => {
    expect(STATUS_TO_STATE.transcribing).toBe('running');
    expect(isRunningStatus('transcribing')).toBe(true);
    expect(STATUS_BASELINE_FRACTION.transcribing).toBeLessThan(STATUS_BASELINE_FRACTION.received);
  });
```
Read `pipeline.test.ts`; if it asserts `ENTRY_STAGES.length` or a stage-key list, bump the expected count by one and add `'transcribing'` at index 0. If it asserts `STATUS_TO_STATE`/`STATUS_BASELINE_FRACTION` key counts, bump those too.

- [ ] **Step 5: GREEN** — `npx jest src/data/__tests__/pipelineUtils.test.ts` then `npm run test:ci` (100% on `pipelineUtils.ts` + `pipeline.ts`) then `npm run typecheck`.
- [ ] **Step 6: Commit** — `feat(pipeline): transcribing stage before cleaning`.

---

## Manual verification (flags ON dev build, backend deployed)

- [ ] Short cloud take (< 3 min) → sync path unchanged (transcribes in-app, `submit_entry`).
- [ ] Long cloud take (≥ 3 min) → card shows "Transcribing" → server transcribes via webhook → card advances `cleaning → … → enriched`.
- [ ] Kill the app mid-upload → durable-queue retry on relaunch re-uploads + re-admits.
- [ ] Flags OFF → on-device whisper only; no upload, no async path, no Storage.

## Out of scope (this plan)

Backend (separate plan); App Privacy/BAA/consent-copy (ops/legal); on-device SpeechAnalyzer.

## Self-Review

- **Spec coverage:** §4 selector → C1; §5.1 client flow → C2/C3/C4; §6 pipeline wiring → C5; §9 flag-gating → C1 test + C3. ✓
- **Placeholder scan:** the two collected/tested tasks (C1, C5) carry complete code + tests; the coverage-excluded glue tasks (C2/C3/C4) give verbatim signatures + integration points + the exact pattern file/line to mirror, matching the repo's exclusion convention. Bounded lookups (exact `submitEntry` idioms, `pipeline.test.ts` count asserts, `watchPipeline` stage-entry shape) are called out as concrete read-and-mirror steps, not vague TODOs. ✓
- **Type/name consistency:** `shouldUseAsyncTranscription`, `ASYNC_TRANSCRIPTION_THRESHOLD_SEC`, `uploadEntryAudio`, `submitAudioEntry`, status `transcribing`, bucket `entry-audio` used identically here and matching the backend plan's RPC/queue/status/bucket names. ✓
