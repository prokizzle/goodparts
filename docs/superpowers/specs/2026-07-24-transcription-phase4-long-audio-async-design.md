# Transcription Phase 4 — Long-audio async cloud transcription (Storage + worker + webhook)

Status: **Design approved.** Successor to Phase 3 (`docs/superpowers/specs/2026-07-23-transcription-phase3-cloud-default-consent-design.md`).
Spans two repos: the app (`goodparts`) and the backend (`feeling-mindful-supabase`).

## 1. Goal

Make cloud transcription work reliably for recordings up to the existing 30-minute cap
(`RECORDING_MAX_DURATION_SEC = 30 * 60`, ~57 MB WAV). Today the cloud path can't: it
transcribes synchronously inside the `transcribe` Edge Function, whose poll loop is capped
at ~114 s (`MAX_POLLS = 25`) to stay under Supabase's ~150 s Edge wall-clock. A long take
takes AssemblyAI longer than that → the Edge Function returns 504 and the take fails. The
payload is **not** the blocker (57 MB is under the Edge Function's 120 MB cap); the blocker
is the in-request wait.

The backend authors already flagged the fix in-code (`functions/transcribe/handler.ts:4-9,
110-117, 245-250`): "the real fix is an async job + AssemblyAI webhook so cleanup isn't
racing the wall-clock." This phase builds that.

## 2. Compliance constraint (extends the flag-flip gate)

Phase 3 kept audio out of our infrastructure entirely — the Edge Function streams bytes
straight to AssemblyAI in memory; nothing at rest in Supabase. **This phase changes that:**
long-audio takes upload the WAV to a private Supabase Storage bucket, where it resides
**transiently** (deleted immediately after the worker hands it to AssemblyAI — residency on
the order of seconds). That is still server-side audio-at-rest, so the ops/legal gate that
already blocks flag-flip **grows**:

- The App Store Connect **App Privacy label** must cover audio touching Supabase Storage,
  not only AssemblyAI.
- The **BAA / data-processing scope** must include Supabase Storage.
- Consent copy ("sent securely off-device, transcribed, then deleted") stays broadly
  accurate — the audio *is* deleted — but the disclosure of *where* it transits should be
  reviewed.

As in Phases 2–3, **all of this ships behind the existing `EXPO_PUBLIC_CLOUD_TRANSCRIBE` +
`EXPO_PUBLIC_USE_SUPABASE` flags.** With the flags off (production default until compliance
clears), every path resolves to on-device whisper and none of the code below runs — zero
behavior change.

## 3. Architecture — units and boundaries

Hybrid: short cloud takes keep today's fast synchronous path; only long takes go async.

| Unit | Repo/File | Responsibility |
|---|---|---|
| Path selector (pure) | `goodparts` `src/services/transcription/asyncTranscriptionState.ts` (new) | `shouldUseAsyncTranscription({ durationSec })` → boolean; threshold-based |
| Async upload+submit (glue) | `goodparts` `src/services/recording.ts` (extend the durable-queue job action) | Upload WAV to Storage, call `submit_audio_entry`, resolve the pending card |
| Audio submit RPC | `feeling-mindful-supabase` migration | `submit_audio_entry(...)` — gated insert of a `transcribing` entry + a `transcription` pgmq job |
| Worker transcription stage | `feeling-mindful-supabase` `worker/src` | `drainTranscription()` — download audio, submit to AssemblyAI with a webhook, delete the object |
| Completion webhook | `feeling-mindful-supabase` worker route | `POST /webhooks/transcription` — write transcript, hand off to enrichment |
| Reconciliation | `feeling-mindful-supabase` `pg_cron` + `pg_net` | Poll `transcribing` entries whose webhook never arrived |
| Pipeline wiring (client) | `goodparts` pipeline modules | Render a `transcribing` stage before `cleaning` |

The existing enrichment pipeline (`cleaning → … → enriched`) is **untouched** — it starts
once `transcript` is populated and the entry is enqueued on `entry_pipeline`, exactly as it
does for a text `submit_entry` today.

## 4. Path selection (client, pure)

`shouldUseAsyncTranscription({ durationSec }): boolean` — true when the effective engine is
cloud (caller-supplied) **and** `durationSec >= ASYNC_TRANSCRIPTION_THRESHOLD_SEC`.

- `ASYNC_TRANSCRIPTION_THRESHOLD_SEC`: tunable constant, default **180 s (3 min)**. Chosen
  so short takes reliably complete inside the sync Edge Function's ~114 s poll budget given
  AssemblyAI's variable (typically sub-realtime) processing time, with margin. Validate
  against real AssemblyAI latency before flag-flip; adjust the constant if needed.
- The selector is pure and 100%-tested across the matrix (below/at/above threshold).

Selection is consulted only on the cloud path; on-device whisper is unaffected.

## 5. Async flow

### 5.1 Client (goodparts)

The durable transcription queue (`recording.ts`, AsyncStorage key
`goodparts.transcriptionQueue.v1`) already owns a WAV per take and retries on failure. For a
long cloud take its per-job action becomes **upload + submit** instead of **transcribe**:

1. Upload the WAV to Storage at `entry-audio/{uid}/{jobId}-{createdAt}.wav` (authed). The
   object-key suffix comes from `transcriptionQueue.storageObjectKey(job)`; `uploadEntryAudio`
   (`src/supabase/journal.ts`) prefixes `{uid}/` and appends `.wav`. **`jobId` alone is not
   the key**: `jobId` is a per-app-session counter that resets when the durable queue is
   empty at startup, so it recurs across relaunches and — with `upsert: true` — a new take
   could silently overwrite an unrelated earlier take's still-pending audio. Mixing in the
   job's `createdAt` makes the key unique per submission while staying identical across a
   retry of the same job (so a retry re-upserts its own object rather than orphaning one).
2. Call `submit_audio_entry(p_storage_path, p_audio_duration, p_prompt_id)` → returns the new
   `entry_id`. The entry now exists server-side in status `transcribing`.
3. Resolve the durable-queue pending card and delete the local WAV. The **entry's** own
   pipeline card (Realtime-driven) takes over, showing `transcribing → … → enriched`.

Retries reuse the existing durable-queue machinery: an upload or RPC failure retains the WAV
+ persisted job for retry/relaunch, and surfaces the existing failed-card copy after the
existing attempt budget. When the upload SUCCEEDS but step 2 fails, the client also issues a
best-effort delete of the just-uploaded object (`deleteEntryAudio`) before falling into that
failure path — nothing server-side collects an object no entry references, so without it the
audio would sit at rest indefinitely and break the transient-residency premise in §2. The
delete is bounded and its own failures are swallowed (Sentry-reported only), so it can never
mask the original error or change the retain/retry semantics above. The optimistic entry placeholder (`journalStore.ts`) must accept a
`transcribing` seed status (it currently hardcodes `received`).

### 5.2 Backend (feeling-mindful-supabase)

- **Migration:**
  - Add `'transcribing'` to the `entry_status` enum, ordered before `received`.
  - Make `entries.transcript` nullable (text is not available at insert for audio entries).
- **Storage:** create a private `entry-audio` bucket and `storage.objects` RLS scoping read
  /write/delete to the authenticated `user_id` path prefix.
- **RPC `submit_audio_entry(p_storage_path text, p_audio_duration numeric, p_prompt_id uuid
  default null) returns uuid`** (`security definer`): run the **same** trial/subscription/
  daily-quota gates as `submit_entry`; insert an `entries` row with `status='transcribing'`,
  `transcript = null`, the storage path, duration, and prompt id; enqueue a job on a **new
  `transcription` pgmq queue**; return the `entry_id`.
- **Worker `drainTranscription()`** (mirrors `drainEntryPipeline`, `worker/src/worker.ts`):
  read a `transcription` job → download the audio object from Storage → `POST /v2/upload`
  then `POST /v2/transcript` to AssemblyAI **with `webhook_url`** set to the worker route
  (carrying the `entry_id`, protected by a shared secret) → **delete the Storage object
  immediately** → leave the entry in `transcribing`, awaiting the webhook. No poll loop.

### 5.3 Completion webhook

`POST /webhooks/transcription` on the existing worker HTTP server (`worker/src/index.ts`,
same shared-secret pattern as the RevenueCat route):

1. Verify the shared secret; resolve the `entry_id`.
2. `GET /v2/transcript/{id}` for the completed text (webhook payloads may omit the full
   transcript).
3. Update the entry: `transcript = text`, `status = 'received'`.
4. `pgmq.send('entry_pipeline', …)` — the existing enrichment pipeline runs unchanged.
5. `DELETE /v2/transcript/{id}` on AssemblyAI (discard the remote copy).

Realtime (Postgres CDC on `entries`) pushes each status change to the subscribed client.

### 5.4 Reconciliation (pg_cron + pg_net)

A periodic `pg_cron` job (both `pg_cron` and `pg_net` are already installed) selects
`transcribing` entries older than a grace window (webhook missed, or AssemblyAI stuck),
polls AssemblyAI for their transcript id, and either completes them (as the webhook would)
or fails them past a hard timeout. This also resolves the AssemblyAI cleanup-race the
authors flagged (orphaned remote transcripts/audio get `DELETE`d here).

## 6. Client pipeline wiring

Add `transcribing` in the four string-keyed places the codebase map identified, so the card
renders a "Transcribing" stage before "cleaning" instead of treating the status as drift and
flipping the card to `failed`:

- `ENTRY_STAGES` (`src/data/pipeline.ts`) — insert a stage entry (key + copy) before `cleaning`.
- `STATUS_TO_STATE` (`src/data/pipelineUtils.ts`) → `'running'` (and therefore
  `isRunningStatus` returns true, so a live listener is acquired).
- `STATUS_BASELINE_FRACTION` (`src/data/pipelineUtils.ts`) — a low starting fraction.
- `watchPipeline`'s local `stages` map (`src/store/journalStore.ts`) — else `apply`
  early-returns and no live progress is recorded.

## 7. Error handling

- **Client upload / RPC failure** → durable-queue retry; failed card after the existing
  attempt budget, using the existing stable copy.
- **Worker download / AssemblyAI submit failure** → entry `status='failed'` → Realtime.
- **Webhook never arrives / AssemblyAI reports error** → reconciliation completes or fails
  the entry after the grace/hard-timeout window.
- Every failure collapses to the existing stable, user-facing card copy — nothing
  AssemblyAI- or storage-specific leaks into the UI.

## 8. Testing

- **Pure, 100%-tested:** `shouldUseAsyncTranscription` (threshold matrix), the storage-path
  builder, the webhook-payload parser, and the reconciliation-eligibility predicate
  (age/status/timeout).
- **Glue** (RN durable-queue action, worker stage, SQL migration/RPC, webhook route) follows
  each repo's existing coverage-exclusion conventions.
- **Manual (flags ON, dev build):** short cloud take → sync path unchanged; long cloud take
  (≥ threshold) → uploads → `transcribing` card → webhook completes → enrichment → `enriched`;
  kill mid-upload → durable-queue retry on relaunch; simulate a missed webhook → reconciliation
  completes it; flags OFF → everything on-device whisper, no async path, no Storage.

## 9. Flag gating / zero behavior change

- Client async-path selection is reached only when the effective engine is cloud, which
  requires `cloudTranscriptionEnabled()` (the Phase-2 dual-flag gate). Flags off ⇒ whisper ⇒
  neither cloud path runs. Assert this in the selector's tests.
- The backend pieces (bucket, enum value, RPC, worker stage, webhook, cron) are dormant until
  the client calls `submit_audio_entry`, which only the flag-gated async path does.

## 10. Out of scope (ops/legal — before flag-flip) and later

- App Privacy label re-file covering Supabase Storage audio, BAA/data-processing scope update
  to include Supabase Storage, consent-copy review (§2).
- iOS 26 SpeechAnalyzer on-device engine (`speechAnalyzerOnDevice`, a later on-device path).
- Diarization / non-English language codes (the Edge Function is English-only today).
- Raising `RECORDING_MAX_DURATION_SEC` beyond 30 min (async removes the sync-timeout reason,
  but that is a separate product decision).
