# Non-blocking background transcription

**Date:** 2026-07-02
**Status:** Design approved, ready for implementation

## Problem

Since the realtime→full-file transcription rewrite (#69), whisper transcribes the
**whole take after stop**. During that window the journal record control is
replaced by a non-interactive `RecordHeroTranscribing` indicator
(`RecordHeroCard.tsx`), so the user **cannot start a new entry until
transcription finishes**. The block scales with entry length — a short entry is
~1–3 s, but a near-30-min take can stall the record button for a long time
(whisper `small.en`, on-device, whole file).

The old realtime path transcribed *during* recording, so post-stop was
near-instant; #69 traded that for accuracy (no slice-boundary drops / early
cutoff). We keep #69's accuracy but remove the post-stop block by moving
transcription off the recording lifecycle into a background queue.

## Goal

The record button returns to idle the instant capture stops. Transcription runs
in the background, serialized on whisper's single context. A still-transcribing
entry shows in the journal feed as an **optimistic pending card** that reconciles
to the real entry when done. No supersede, no data loss.

## §1 Architecture — decouple transcription from the session

Two independent pipelines:

- **Live capture** (unchanged): the mic + `audioSessionGeneration` generation
  model keeps guarding *only the live audio session* (double-tap protection,
  auto-stop, session ownership). It never waits on whisper.
- **Background transcription queue** (new): a FIFO of
  `{ jobId, wavUri, durationSec, promptId, createdAt }`, drained by a
  **single-flight worker** (whisper's context is one instance → transcribe
  serially).

New stop flow:
1. Detach capture → PCM chunks.
2. `buildWavBase64FromBytes` → write to a **jobId-scoped WAV on disk** (not held
   in memory — bounds memory to one WAV at a time; a 30-min take is ~58 MB and
   must not accumulate).
3. **Restore the audio session immediately** (`allowsRecording:false`) — mic
   freed now.
4. Enqueue the transcription job + emit an **optimistic pending entry**.
5. Return — no `await` on transcribe; the mic button goes idle instantly.

The worker drains: `ctx.transcribe(wavUri)` → `extractTranscription` → hand
`(text, duration, promptId)` to the store's save path → delete the WAV. A new
recording can capture while a prior job transcribes (mic ≠ whisper context);
their two `transcribe()` calls serialize in the queue. Transcription is no longer
tied to session ownership, so the generation model no longer discards a "stale"
transcription.

## §2 Service layer — the queue + what's pure/testable

**New `src/services/transcriptionQueue.ts`** — a **pure state machine**
(100%-covered):
- `TranscriptionJob = { jobId; wavUri; durationSec; promptId: string | null; createdAt }`
- Reducer over `{ queue: Job[]; activeId: string | null }`: `enqueue`,
  `startNext` (picks head if idle), `complete(jobId)`, `fail(jobId)`. Guarantees
  FIFO + single-flight. No I/O.

**`recording.ts` changes:**
- `finalizeRecording` splits. The body up to "write WAV" becomes the synchronous
  **stop path** (`stopRecording` calls it, returns fast). The transcribe+await
  moves into the worker.
- Module-level worker `drainTranscriptions()`: single-flight (`transcribeInFlight`
  guard). Loops the reducer: take active job → `withTimeout(ctx.transcribe(wavUri)
  .promise, …)` → `extractTranscription` → invoke `onTranscribed(text,
  durationSec, promptId, jobId)` → `complete`/`fail` → `FileSystem.deleteAsync
  (wavUri)` → recurse until empty.
- `jobId`: a monotonic counter (`transcriptionSeq++`) — deterministic, no
  `Date.now()`/random. WAV path = `recording-<jobId>.wav`.
- `onPending` / `onTranscribed` / `onFailed` callbacks wired by `useRecordingFlow`
  to store actions, keeping `recording.ts` free of store imports (same inversion
  as today's `onStateChange`).
- Delete the session-supersede logic in the *transcription* path (the `owns()`
  checks that discarded a superseded transcription) — transcription no longer
  keys on `audioSessionGeneration`. The generation model stays for the live
  session paths only.

Whisper serialization: the single-flight worker is the only caller of
`ctx.transcribe`, so two entries never transcribe at once.

## §3 State, UI, reconciliation (the optimistic card)

**Store (`journalStore`)** — new `pendingTranscriptions: PendingTranscription[]`:
- `PendingTranscription = { jobId; durationSec; promptId; createdAt; status:
  'transcribing' | 'failed'; error? }`
- Actions: `addPendingTranscription`, `failPendingTranscription(jobId, error)`,
  `resolvePendingTranscription(jobId)`.
- **Pure reducer** in a covered `pendingTranscriptions.ts`: `add`, `fail`,
  `resolve`, `mergeForFeed(pending, entries)` (display order + dedup).
  100%-covered.

**Wiring** (via `useRecordingFlow` callbacks):
- `onPending(jobId, duration, promptId)` → `addPendingTranscription`.
- `onTranscribed(text, duration, promptId, jobId)` → `saveEntry(text, duration,
  promptId)`; on submit success → `resolvePendingTranscription(jobId)`.
- `onFailed(jobId, err)` → `failPendingTranscription(jobId, err)`.

**Reconciliation** (no double-show):
- The pending card lives from **stop** until **`submit_entry` succeeds**. On
  success, `resolve` removes it; the real entry is already inserted (optimistic
  insert of the returned `entryId` at `status:'received'`, or it arrives via the
  existing `loadAll`/realtime). Resolve-after-insert ordering closes the gap.

**Journal feed** (`journal.tsx`): render `pendingTranscriptions` **above**
entries — a `PendingEntryCard` (spinner + duration + `createdAt`, or a Retry
button when `failed`). The record hero returns to **idle** the instant capture
stops; the button's blocking `isTranscribing` state (`RecordHeroTranscribing`) is
retired — "transcribing" now lives per-card in the feed.

**Failure UX:** a `failed` card shows "Couldn't transcribe" + **Retry**
(re-enqueues the same on-disk WAV) and **Discard** (deletes WAV + drops card).

## §4 Edges, kill-safety, limits, testing

**App killed / backgrounded mid-transcription.** The pending card + WAV would
orphan. **Persist the queue** (jobId → wavUri + meta) to a small on-disk file /
AsyncStorage. On launch: re-enqueue any persisted job whose WAV still exists;
drop entries whose WAV is gone; and **sweep orphaned `recording-*.wav`** not in
the persisted queue (otherwise failed/killed jobs leak WAV files). This makes the
queue durable across kills and self-cleaning. (Recommended; the startup sweep is
required regardless of durability to avoid file leaks.)

**Memory.** WAV lives on disk, never buffered per-pending-job; only one WAV is
materialized transiently during `buildWav`. Bounded regardless of queue depth.

**Ordering.** FIFO. A new recording's job queues behind the in-flight one. The
mic is always free; only the whisper step serializes.

**Audio session.** Stop restores `allowsRecording:false` immediately; the worker's
`transcribe` never touches the session, so a new recording can re-enable it
without racing a background transcription.

**Whisper context.** The single-flight worker is the sole `transcribe` caller —
device-verify that `whisper.rn` tolerates a `transcribe()` call queued right after
a prior one completes on the same context (expected fine; it's sequential).

**Testing.**
- `transcriptionQueue.ts` (FIFO/single-flight reducer) + `pendingTranscriptions.ts`
  (add/fail/resolve/mergeForFeed) → 100% unit coverage.
- `recording.ts`, `useRecordingFlow.ts`, `journalStore.ts` stay coverage-excluded;
  `.tsx` not unit-tested.
- **Device-verify:** stop → button immediately free; record a second entry while
  the first transcribes; long take doesn't block; pending card reconciles to the
  real entry; failure → Retry/Discard; kill mid-transcription → resume on launch;
  no orphaned WAVs.

## Rollout

Single client-only PR (no backend). Strictly better UX than the current block, so
it can ship directly — but it changes the core recording flow, so device
verification (above) gates the release. The `RecordHeroTranscribing` blocking
state is removed as part of this change.
