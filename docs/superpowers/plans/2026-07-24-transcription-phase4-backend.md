# Transcription Phase 4 — Backend Implementation Plan (feeling-mindful-supabase)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.
> **TARGET REPO:** `feeling-mindful-supabase` (sibling of `goodparts`). All file paths below are relative to that repo. Spec: `goodparts/docs/superpowers/specs/2026-07-24-transcription-phase4-long-audio-async-design.md`.
> **Companion:** the client plan `2026-07-24-transcription-phase4-client.md` (in `goodparts`) depends on Tasks B1–B3 here (the `transcription` status, the `entry-audio` bucket, and the `submit_audio_entry` RPC). Build this plan first.

**Goal:** Add a server-side async transcription stage so long cloud recordings (up to 30 min) are transcribed by AssemblyAI via an async webhook instead of a synchronous in-request poll, then flow into the existing enrichment pipeline unchanged.

**Architecture:** Client uploads the WAV to a new private `entry-audio` Storage bucket and calls a new `submit_audio_entry` RPC, which creates an entry in a new `transcribing` status and enqueues a new `transcription` pgmq queue. A new worker drain (`drainTranscription`) downloads the audio, submits it to AssemblyAI with a `webhook_url`, and deletes the object. AssemblyAI calls a new worker webhook route on completion; the route writes the transcript, flips the entry to `received`, and enqueues `entry_pipeline` — the existing LLM pipeline is untouched. A `pg_cron` reconciliation sweep covers missed webhooks.

**Tech Stack:** Supabase Postgres (migrations, pgTAP, pgmq, pg_cron, pg_net, Storage), Node 22 worker (`worker/src`, `postgres.js`, Vitest), AssemblyAI EU API.

## Global Constraints

- **Flag-gated / dormant until used:** none of this runs until the client calls `submit_audio_entry` (only the flag-gated client async path does). No existing behavior changes.
- **Enrichment pipeline untouched:** `ENTRY_STAGES` and `processEntry` are not modified; the transcription stage hands off to `entry_pipeline` exactly as `submit_entry` does today.
- **Migrations are the source of truth** (AGENTS.md). Name migrations `20260724NNNNNN_<snake>.sql` (day `20260724` + 6-digit sequence). After each migration: `supabase db reset` locally; run Squawk on changed files: `npx --yes squawk-cli --config .squawk.toml supabase/migrations/<file>.sql`.
- **Schema/RLS changes require `supabase test db` (pgTAP) + Squawk** before commit (AGENTS.md).
- **Worker secrets follow least-privilege:** each webhook gets its own `*_SECRET` env var defaulting to `""` (fail closed), read in `worker/src/config.ts` — never `required()`.
- **AssemblyAI base is EU:** `https://api.eu.assemblyai.com`; auth is the raw API key in a bare `authorization` header (no `Bearer`).

---

### Task 1: Schema migration — `transcribing` status, nullable transcript, `audio_path`, `transcription` queue

**Files:**
- Create: `supabase/migrations/20260724000001_transcription_schema.sql`
- Test: extend `supabase/tests/` in Task B3 (no standalone DDL test)

**Interfaces — Produces:**
- `entry_status` enum gains value `'transcribing'`.
- `public.entries.transcript` becomes nullable; new columns `public.entries.audio_path text` and `public.entries.transcript_provider_id text`.
- pgmq queue `transcription` exists.

- [ ] **Step 1: Write the migration**

```sql
-- Phase 4 long-audio async transcription: a pre-enrichment "transcribing" state.
-- An audio-first entry is admitted before its transcript exists (the worker fills
-- it in from AssemblyAI via webhook), so transcript must be nullable and the entry
-- carries the Storage object path the worker will download + delete.

-- New status. Appended (not ordered) — display order is controlled client-side by
-- ENTRY_STAGES, so the enum's physical order is irrelevant. IF NOT EXISTS makes the
-- migration idempotent under `supabase db reset`.
alter type public.entry_status add value if not exists 'transcribing';

-- Transcript is not available at insert for an audio-first entry.
alter table public.entries alter column transcript drop not null;

-- The private Storage object key (entry-audio/{uid}/{jobId}.wav) the worker reads
-- then deletes. Null for text-submitted (short/on-device) entries.
alter table public.entries add column if not exists audio_path text;

-- The AssemblyAI transcript id for an in-flight async transcription. Written when
-- the worker submits, read by the completion webhook and the reconciliation sweep
-- to correlate a callback back to its entry. A dedicated column (rather than
-- overloading pipeline_jobs.stage, which the enrichment machinery owns).
alter table public.entries add column if not exists transcript_provider_id text;

-- Durable queue for the transcription stage, mirroring the other three queues.
select pgmq.create('transcription');
```

- [ ] **Step 2: Apply + lint**

```bash
supabase db reset
npx --yes squawk-cli --config .squawk.toml supabase/migrations/20260724000001_transcription_schema.sql
```
Expected: reset succeeds; Squawk passes (note: `add value` is not transaction-safe to *use* in the same tx, but this migration only *adds* it — if Squawk flags `prefer-robust-stmts`/`adding-enum-value`, confirm the migration contains no statement that *uses* `'transcribing'`, then accept the warning per repo convention).

- [ ] **Step 3: Commit** — `feat(db): transcribing status + nullable transcript + audio_path + transcription queue`.

---

### Task 2: Storage bucket `entry-audio` + RLS

**Files:**
- Create: `supabase/migrations/20260724000002_entry_audio_bucket.sql`
- Modify: `supabase/config.toml` (declare the local bucket so `supabase start` provisions it)

**Interfaces — Produces:** a private bucket `entry-audio`; `storage.objects` RLS letting an authenticated user read/write/delete only under their own `{uid}/…` prefix.

- [ ] **Step 1: Write the migration** (no storage precedent exists — author from scratch)

```sql
-- Private bucket holding a long-recording WAV only transiently: the client uploads
-- it, the worker downloads it to hand to AssemblyAI, then deletes it (residency ~seconds).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('entry-audio', 'entry-audio', false, 62914560, array['audio/wav','audio/x-wav'])
on conflict (id) do nothing;  -- 60 MiB cap (~30 min @ 16 kHz mono 16-bit is ~57 MB)

-- RLS: an authenticated user may only touch objects under their own uid prefix,
-- i.e. the object name must start with '<auth.uid()>/'. The worker uses the
-- service-role key and bypasses these policies.
create policy "entry-audio: insert own prefix"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'entry-audio'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "entry-audio: read own prefix"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'entry-audio'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "entry-audio: delete own prefix"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'entry-audio'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
```

- [ ] **Step 2: Declare the bucket in `config.toml`** so local `supabase start` provisions it (uncomment/add under the `[storage]` block):

```toml
[storage.buckets.entry-audio]
public = false
file_size_limit = "60MiB"
allowed_mime_types = ["audio/wav", "audio/x-wav"]
objects_path = "./entry-audio"
```

- [ ] **Step 3: Apply + lint**

```bash
supabase db reset
npx --yes squawk-cli --config .squawk.toml supabase/migrations/20260724000002_entry_audio_bucket.sql
```

- [ ] **Step 4: Commit** — `feat(storage): private entry-audio bucket + per-user RLS`.

---

### Task 3: `submit_audio_entry` RPC + pgTAP test

**Files:**
- Create: `supabase/migrations/20260724000003_submit_audio_entry.sql`
- Create: `supabase/tests/submit_audio_entry_test.sql`

**Interfaces — Consumes:** `entries` (nullable transcript + `audio_path`), status `transcribing`, queue `transcription` (Task B1).
**Interfaces — Produces:** `public.submit_audio_entry(p_storage_path text, p_audio_duration numeric default null, p_prompt_id uuid default null) returns uuid` — same gates as `submit_entry`; inserts a `transcribing` entry (transcript null, `audio_path = p_storage_path`) + idempotent pipeline job; enqueues `transcription`.

- [ ] **Step 1: Confirm the current `submit_entry` signature** (a later migration may have added `p_prompt_id` + prompt linkage beyond the original 2-arg version):

```bash
grep -rl "function public.submit_entry" supabase/migrations | sort | tail -1
```
Read that file. If it takes `p_prompt_id` and links a prompt, fold the same handling into the RPC below (add the `p_prompt_id` param — already present — and mirror the prompt-linkage lines). Otherwise the version below is complete.

- [ ] **Step 2: Write the RPC** (mirrors `submit_entry`; the only changes are the audio insert + the `transcription` queue)

```sql
-- submit_audio_entry: the audio-first admit path for long recordings. Same gates as
-- submit_entry (SECURITY DEFINER), but the transcript is not available yet — the entry
-- is created in 'transcribing' with the Storage object path, and the transcription
-- worker (drainTranscription -> AssemblyAI webhook) fills in the transcript before the
-- entry enters the normal entry_pipeline. Client calls:
--   supabase.rpc('submit_audio_entry', { p_storage_path, p_audio_duration, p_prompt_id })

create or replace function public.submit_audio_entry(
  p_storage_path   text,
  p_audio_duration numeric default null,
  p_prompt_id      uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public, pgmq, extensions
as $$
declare
  v_uid          uuid := auth.uid();
  v_sub          public.subscription_status;
  v_trial        integer;
  v_count        integer;
  v_entry_id     uuid;
  v_today        date := current_date;
  c_trial_limit  constant integer := 5;
  c_daily_limit  constant integer := 50;
begin
  if v_uid is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if coalesce(btrim(p_storage_path), '') = '' then
    raise exception 'empty_storage_path' using errcode = '22023';
  end if;

  insert into public.profiles (user_id) values (v_uid)
    on conflict (user_id) do nothing;

  select subscription_status, trial_entries_used
    into v_sub, v_trial
    from public.profiles where user_id = v_uid;

  -- Trial / subscription gate (subscribed users skip the trial cap).
  if (v_sub is distinct from 'active' and v_sub is distinct from 'inGracePeriod')
     and v_trial >= c_trial_limit then
    raise exception 'trial_exhausted' using errcode = 'P0001';
  end if;

  -- Daily entry quota — a hard cost ceiling for everyone. Atomic upsert; the
  -- raise below rolls back the increment so a rejected attempt doesn't consume.
  insert into public.rate_limits (user_id, bucket, count, day_key)
    values (v_uid, 'entries', 1, v_today)
  on conflict (user_id, bucket) do update
    set count   = case when public.rate_limits.day_key = v_today
                       then public.rate_limits.count + 1 else 1 end,
        day_key = v_today,
        updated_at = now()
  returning count into v_count;

  if v_count > c_daily_limit then
    raise exception 'daily_quota_exceeded' using errcode = 'P0001';
  end if;

  -- Create the entry (no transcript yet) + idempotent job, then enqueue transcription.
  insert into public.entries (user_id, transcript, audio_path, audio_duration, status)
    values (v_uid, null, btrim(p_storage_path), p_audio_duration, 'transcribing')
    returning id into v_entry_id;

  insert into public.pipeline_jobs (entry_id, user_id, stage)
    values (v_entry_id, v_uid, 'transcribing')
    on conflict (entry_id) do nothing;

  perform pgmq.send('transcription',
    jsonb_build_object('entry_id', v_entry_id, 'user_id', v_uid));

  return v_entry_id;
end;
$$;

revoke all     on function public.submit_audio_entry(text, numeric, uuid) from public, anon;
grant  execute on function public.submit_audio_entry(text, numeric, uuid) to authenticated;
```

- [ ] **Step 3: Write the pgTAP test** (mirror `submit_entry_test.sql`)

```sql
-- submit_audio_entry RPC: gate + audio-first create (transcribing) + enqueue (pgTAP).
begin;
select plan(5);

insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
values ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'bob@test.dev', now(), now());

set local role authenticated;
set local "request.jwt.claims" = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';

select lives_ok(
  $$ select public.submit_audio_entry('22222222-2222-2222-2222-222222222222/j1.wav', 1200) $$,
  'authenticated user can submit an audio entry via the RPC'
);

set local role postgres;
select is(
  (select status::text from public.entries
     where user_id = '22222222-2222-2222-2222-222222222222'),
  'transcribing', 'audio entry is created in the transcribing status'
);
select is(
  (select transcript is null from public.entries
     where user_id = '22222222-2222-2222-2222-222222222222'),
  true, 'transcript is null until the worker fills it in'
);
select is(
  (select count(*)::int from pgmq.q_transcription),
  1, 'a message was enqueued to the transcription queue'
);

-- Trial gate still applies to the audio path.
update public.profiles
  set subscription_status = 'expired', trial_entries_used = 5
  where user_id = '22222222-2222-2222-2222-222222222222';
set local role authenticated;
set local "request.jwt.claims" = '{"sub":"22222222-2222-2222-2222-222222222222","role":"authenticated"}';
select throws_ok(
  $$ select public.submit_audio_entry('22222222-2222-2222-2222-222222222222/j2.wav', 60) $$,
  'P0001', 'trial_exhausted',
  'trial-exhausted free user is blocked on the audio path too'
);

select * from finish();
rollback;
```

- [ ] **Step 4: Run + lint**

```bash
supabase db reset && supabase test db
npx --yes squawk-cli --config .squawk.toml supabase/migrations/20260724000003_submit_audio_entry.sql
```
Expected: pgTAP plan of 5 all pass.

- [ ] **Step 5: Commit** — `feat(db): submit_audio_entry RPC + pgTAP`.

---

### Task 4: Worker AssemblyAI client module + config + Vitest

**Files:**
- Create: `worker/src/assemblyai.ts`
- Create: `worker/src/__tests__/assemblyai.test.ts`
- Modify: `worker/src/config.ts` (add AssemblyAI + Supabase + webhook config)
- Modify: `worker/package.json` (add `@supabase/supabase-js`)

**Interfaces — Produces:**
- `submitTranscription(audio: Uint8Array, webhookUrl: string, webhookSecret: string): Promise<string>` → returns the AssemblyAI `transcript_id` (does upload + create-with-webhook; no poll).
- `fetchTranscriptText(id: string): Promise<string>` → GET the completed transcript's `text`.
- `deleteTranscript(id: string): Promise<void>`.

- [ ] **Step 1: Add config** (`worker/src/config.ts`) — mirror the least-privilege secret pattern:

```typescript
  // AssemblyAI (EU). Key lives only in the worker env, never DB/client.
  assemblyAiApiKey: process.env.ASSEMBLYAI_API_KEY ?? "",
  // Supabase service-role client for downloading the uploaded WAV from Storage.
  supabaseUrl: process.env.SUPABASE_URL ?? "",
  supabaseServiceKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? "",
  // Public HTTPS base the AssemblyAI webhook should call back (this worker).
  publicWebhookBase: process.env.PUBLIC_WEBHOOK_BASE ?? "",
  // Dedicated shared secret AssemblyAI echoes back on the completion webhook.
  transcriptionWebhookSecret: process.env.TRANSCRIPTION_WEBHOOK_SECRET ?? "",
```
Add the queue name to the existing `queues` block:
```typescript
  queues: {
    transcription: "transcription",   // NEW — first in the chain
    entryPipeline: "entry_pipeline",
    postEnrichment: "post_enrichment",
    seedPrompts: "seed_prompts",
  },
```

- [ ] **Step 2: Add the dependency**

```bash
cd worker && npm install @supabase/supabase-js
```

- [ ] **Step 3: Write the AssemblyAI client** (`worker/src/assemblyai.ts`) — verbatim endpoints from the edge function, plus the webhook fields:

```typescript
import { config } from "./config.ts";

const ASSEMBLYAI_BASE = "https://api.eu.assemblyai.com";
const WEBHOOK_HEADER = "x-transcription-secret";

/** Upload the audio, then create a transcript with an AssemblyAI webhook callback.
 *  Returns the transcript id; does NOT poll — completion arrives via the webhook. */
export async function submitTranscription(
  audio: Uint8Array,
  webhookUrl: string,
  webhookSecret: string,
): Promise<string> {
  const key = config.assemblyAiApiKey;
  const up = await fetch(`${ASSEMBLYAI_BASE}/v2/upload`, {
    method: "POST",
    headers: { authorization: key },
    body: audio as BodyInit,
  });
  if (!up.ok) throw new Error(`assemblyai upload failed: ${up.status}`);
  const uploadUrl = (await up.json() as { upload_url?: string }).upload_url;
  if (!uploadUrl) throw new Error("assemblyai upload: missing upload_url");

  const create = await fetch(`${ASSEMBLYAI_BASE}/v2/transcript`, {
    method: "POST",
    headers: { authorization: key, "content-type": "application/json" },
    body: JSON.stringify({
      audio_url: uploadUrl,
      language_code: "en",
      webhook_url: webhookUrl,
      webhook_auth_header_name: WEBHOOK_HEADER,
      webhook_auth_header_value: webhookSecret,
    }),
  });
  if (!create.ok) throw new Error(`assemblyai create failed: ${create.status}`);
  const id = (await create.json() as { id?: string }).id;
  if (!id) throw new Error("assemblyai create: missing id");
  return id;
}

/** Fetch the completed transcript text (the webhook body omits it). */
export async function fetchTranscriptText(id: string): Promise<string> {
  const res = await fetch(`${ASSEMBLYAI_BASE}/v2/transcript/${id}`, {
    headers: { authorization: config.assemblyAiApiKey },
  });
  if (!res.ok) throw new Error(`assemblyai get failed: ${res.status}`);
  const body = await res.json() as { status?: string; text?: string; error?: string };
  if (body.status === "error") throw new Error(`assemblyai error: ${body.error ?? "unknown"}`);
  if (typeof body.text !== "string") throw new Error("assemblyai get: missing text");
  return body.text;
}

/** Discard the remote transcript + audio after we've stored the text. */
export async function deleteTranscript(id: string): Promise<void> {
  await fetch(`${ASSEMBLYAI_BASE}/v2/transcript/${id}`, {
    method: "DELETE",
    headers: { authorization: config.assemblyAiApiKey },
  }).catch(() => {});
}

export const WEBHOOK_AUTH_HEADER = WEBHOOK_HEADER;
```

- [ ] **Step 4: Write the Vitest** (`worker/src/__tests__/assemblyai.test.ts`) — `vi.stubGlobal("fetch", …)`:

```typescript
import { describe, it, expect, vi, afterEach } from "vitest";
import { submitTranscription, fetchTranscriptText } from "../assemblyai.ts";

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body, text: async () => "" });

afterEach(() => vi.unstubAllGlobals());

describe("submitTranscription", () => {
  it("uploads then creates a transcript with the webhook fields and returns the id", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(ok({ upload_url: "https://aai/u/1" }))
      .mockResolvedValueOnce(ok({ id: "t_123" }));
    vi.stubGlobal("fetch", fetchMock);

    const id = await submitTranscription(new Uint8Array([1, 2, 3]), "https://w/hook", "secret");

    expect(id).toBe("t_123");
    const createBody = JSON.parse((fetchMock.mock.calls[1][1] as { body: string }).body);
    expect(createBody).toMatchObject({
      audio_url: "https://aai/u/1",
      language_code: "en",
      webhook_url: "https://w/hook",
      webhook_auth_header_value: "secret",
    });
  });
});

describe("fetchTranscriptText", () => {
  it("throws on an error status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ok({ status: "error", error: "bad audio" })));
    await expect(fetchTranscriptText("t_1")).rejects.toThrow(/bad audio/);
  });
});
```

- [ ] **Step 5: Run** — `cd worker && npm test`. Expected: pass.
- [ ] **Step 6: Commit** — `feat(worker): AssemblyAI async client (upload+create+webhook, get, delete)`.

---

### Task 5: Worker transcription stage — `processTranscription` + `drainTranscription`

**Files:**
- Modify: `worker/src/pipeline.ts` (add `processTranscription`)
- Modify: `worker/src/db.ts` (add `getEntryAudio` reader if needed)
- Modify: `worker/src/worker.ts` (add `drainTranscription`, wire into `runLoop` FIRST)
- Create: `worker/src/storage.ts` (Supabase service-role download + delete)
- Create: `worker/src/__tests__/transcription.test.ts`

**Interfaces — Consumes:** `submitTranscription` (B4), `readJobs`/`updateEntry`/`failJob`/`archiveMessage`/`enqueue` (existing `db.ts`), the `transcription` queue (B1/config).
**Interfaces — Produces:** the entry moves `transcribing` → (webhook) → `received`; on submit the Storage object is deleted; `pgmq` chain becomes `transcription → entry_pipeline → post_enrichment`.

- [ ] **Step 1: Storage helper** (`worker/src/storage.ts`)

```typescript
import { createClient } from "@supabase/supabase-js";
import { config } from "./config.ts";

// Service-role client: bypasses the entry-audio RLS to read/delete a user's object.
const supa = createClient(config.supabaseUrl, config.supabaseServiceKey, {
  auth: { persistSession: false },
});

export async function downloadAudio(path: string): Promise<Uint8Array> {
  const { data, error } = await supa.storage.from("entry-audio").download(path);
  if (error || !data) throw new Error(`storage download failed: ${error?.message ?? "no data"}`);
  return new Uint8Array(await data.arrayBuffer());
}

export async function deleteAudio(path: string): Promise<void> {
  await supa.storage.from("entry-audio").remove([path]).catch(() => {});
}
```

- [ ] **Step 2: `getEntryAudio` in `db.ts`** (read the object path for a job)

```typescript
export async function getEntryAudio(entryId: string): Promise<{ audioPath: string | null } | null> {
  const rows = await sql<{ audio_path: string | null }[]>`
    select audio_path from public.entries where id = ${entryId}
  `;
  return rows[0] ? { audioPath: rows[0].audio_path } : null;
}
```

- [ ] **Step 3: `processTranscription` in `pipeline.ts`**

```typescript
import { downloadAudio, deleteAudio } from "./storage.ts";
import { submitTranscription } from "./assemblyai.ts";
import { getEntryAudio } from "./db.ts";

/**
 * Transcription stage: download the uploaded WAV, submit it to AssemblyAI with a
 * webhook callback, delete the Storage object, and leave the entry in 'transcribing'
 * awaiting the webhook (handleTranscriptionWebhook writes the transcript + enqueues
 * entry_pipeline). Throwing here leaves the pgmq message for VT redelivery.
 */
export async function processTranscription(entryId: string, userId: string): Promise<ProcessResult> {
  const claim = await claimJob(entryId);
  if (!claim) return { status: "skipped" };

  const info = await getEntryAudio(entryId);
  if (!info?.audioPath) {
    await updateEntry(entryId, { status: "failed", analysis_error: "audio missing" });
    await failJob(entryId, "audio_path missing");
    return { status: "failed", error: "audio_path missing" };
  }

  const audio = await downloadAudio(info.audioPath);
  const webhookUrl = `${config.publicWebhookBase}/webhooks/transcription?entry_id=${entryId}`;
  const transcriptId = await submitTranscription(audio, webhookUrl, config.transcriptionWebhookSecret);
  await deleteAudio(info.audioPath); // residency ends here — AssemblyAI now holds it
  // Persist the provider id (dedicated column) so the completion webhook and the
  // reconciliation sweep can correlate the callback back to this entry, and clear
  // audio_path now that the object is gone.
  await updateEntry(entryId, { audio_path: null, transcript_provider_id: transcriptId });
  return { status: "done" }; // "done" = submitted; the webhook completes it
}
```
Note: the transcript id lives in the dedicated `entries.transcript_provider_id` column added in Task 1 — do NOT overload `pipeline_jobs.stage` (the enrichment machinery owns that column). Tasks 6 and 7 read `transcript_provider_id`.

- [ ] **Step 4: `drainTranscription` in `worker.ts` + `runLoop` wiring** (mirror `drainEntryPipeline`, add FIRST):

```typescript
async function drainTranscription(): Promise<number> {
  const messages = await readJobs(config.queues.transcription);
  for (const m of messages) {
    try {
      if (m.readCt > config.maxAttempts) {
        await updateEntry(m.entryId, {
          status: "failed",
          analysis_error: "Transcription failed repeatedly. Please try again.",
        });
        await failJob(m.entryId, "max delivery attempts exceeded");
        await archiveMessage(config.queues.transcription, m.msgId);
        continue;
      }
      await processTranscription(m.entryId, m.userId);
      await archiveMessage(config.queues.transcription, m.msgId);
    } catch (err) {
      console.error("worker: transcription error (will retry)", m.entryId, err);
    }
  }
  return messages.length;
}
```
In `runLoop`, add before `drainEntryPipeline`:
```typescript
    processed += await drainTranscription();     // NEW — first in the chain
    processed += await drainEntryPipeline();
    processed += await drainPostEnrichment();
    processed += await drainSeedPrompts();
```
Import `processTranscription` from `./pipeline.ts`.

- [ ] **Step 5: Vitest** (`worker/src/__tests__/transcription.test.ts`) — mock `db`, `storage`, `assemblyai` modules and assert `processTranscription` downloads, submits, and deletes:

```typescript
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../db.ts", () => ({
  claimJob: vi.fn(async () => ({ attempt: 1 })),
  getEntryAudio: vi.fn(async () => ({ audioPath: "uid/j1.wav" })),
  updateEntry: vi.fn(async () => {}),
  setJobStage: vi.fn(async () => {}),
  failJob: vi.fn(async () => {}),
}));
vi.mock("../storage.ts", () => ({
  downloadAudio: vi.fn(async () => new Uint8Array([1])),
  deleteAudio: vi.fn(async () => {}),
}));
vi.mock("../assemblyai.ts", () => ({ submitTranscription: vi.fn(async () => "t_1") }));

import { processTranscription } from "../pipeline.ts";
import { downloadAudio, deleteAudio } from "../storage.ts";
import { submitTranscription } from "../assemblyai.ts";

beforeEach(() => vi.clearAllMocks());

describe("processTranscription", () => {
  it("downloads, submits to AssemblyAI, then deletes the object", async () => {
    const res = await processTranscription("e1", "u1");
    expect(downloadAudio).toHaveBeenCalledWith("uid/j1.wav");
    expect(submitTranscription).toHaveBeenCalled();
    expect(deleteAudio).toHaveBeenCalledWith("uid/j1.wav");
    expect(res.status).toBe("done");
  });
});
```

- [ ] **Step 6: Run** — `cd worker && npm test`. **Commit** — `feat(worker): transcription drain stage (download -> AssemblyAI -> delete)`.

---

### Task 6: Completion webhook route `POST /webhooks/transcription`

**Files:**
- Modify: `worker/src/index.ts` (add the route + `handleTranscriptionWebhook`)
- Create: `worker/src/__tests__/transcription-webhook.test.ts`

**Interfaces — Consumes:** `authorizeWebhook` (`revenuecat.ts`), `readBody`/`safeRespond` (`index.ts`), `fetchTranscriptText`/`deleteTranscript` (B4), `updateEntry`/`enqueue` (`db.ts`).
**Interfaces — Produces:** on AssemblyAI completion the entry gets `transcript` + `status='received'` and is enqueued on `entry_pipeline` (existing enrichment runs unchanged).

- [ ] **Step 1: Add `handleTranscriptionWebhook`** (mirror `handleRevenueCatWebhook`)

```typescript
/**
 * AssemblyAI completion webhook. Verify the shared secret (echoed in the header we
 * set on create), fetch the transcript text, write it to the entry, flip to
 * 'received', and hand off to the enrichment pipeline. entry_id is in the query.
 */
async function handleTranscriptionWebhook(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  res.on("error", () => {});
  const header = req.headers["x-transcription-secret"];
  if (!authorizeWebhook(Array.isArray(header) ? header[0] : header, config.transcriptionWebhookSecret)) {
    return safeRespond(res, 401);
  }
  const url = new URL(req.url ?? "", "http://localhost");
  const entryId = url.searchParams.get("entry_id");
  if (!entryId) return safeRespond(res, 400, "missing entry_id");

  let body: string;
  try {
    body = await readBody(req);
  } catch (e) {
    return safeRespond(res, (e as Error)?.message === "body too large" ? 413 : 400);
  }
  const payload = parseTranscriptionWebhook(body); // { transcriptId, status } | null
  if (!payload) return safeRespond(res, 400, "invalid body");

  try {
    if (payload.status !== "completed") {
      await updateEntry(entryId, { status: "failed", analysis_error: "Transcription failed. Please try again." });
      await deleteTranscript(payload.transcriptId);
      return safeRespond(res, 200, "ignored");
    }
    const text = await fetchTranscriptText(payload.transcriptId);
    // Clear transcript_provider_id on completion so the reconciliation sweep never
    // re-processes an entry the webhook already finished.
    await updateEntry(entryId, { transcript: text, status: "received", transcript_provider_id: null });
    await enqueue(config.queues.entryPipeline, { entry_id: entryId, user_id: null });
    await deleteTranscript(payload.transcriptId);
    return safeRespond(res, 200, JSON.stringify({ ok: true }));
  } catch (err) {
    console.error("transcription webhook: db/aai error", err);
    return safeRespond(res, 500);
  }
}
```
Add a pure parser near the other helpers:
```typescript
export function parseTranscriptionWebhook(raw: string): { transcriptId: string; status: string } | null {
  try {
    const o = JSON.parse(raw) as { transcript_id?: string; status?: string } | null;
    if (o && typeof o.transcript_id === "string" && typeof o.status === "string") {
      return { transcriptId: o.transcript_id, status: o.status };
    }
    return null;
  } catch {
    return null;
  }
}
```
Note: the `entry_pipeline` payload uses `user_id: null` because the enrichment worker re-reads the entry's `user_id`; if `processEntry`/`readJobs` require a non-null `user_id`, source it via `select user_id from entries where id = entryId` first and pass it. Confirm against `readJobs` (it defaults `userId ?? ""`), and `processEntry(entryId, userId)` — pass the real uid to be safe.

- [ ] **Step 2: Register the route** in the `http.createServer` callback (fourth branch):

```typescript
  if (req.method === "POST" && req.url?.startsWith("/webhooks/transcription")) {
    handleTranscriptionWebhook(req, res).catch((err) => {
      console.error("transcription webhook: handler crashed", err);
      safeRespond(res, 500);
    });
    return;
  }
```
(Use `startsWith` because the URL carries the `?entry_id=` query.)

- [ ] **Step 3: Vitest** (`worker/src/__tests__/transcription-webhook.test.ts`) — test `parseTranscriptionWebhook` (pure) + the auth-reject path. Use the `authorizeWebhook` real fn with a known secret:

```typescript
import { describe, it, expect } from "vitest";
import { parseTranscriptionWebhook } from "../index.ts";

describe("parseTranscriptionWebhook", () => {
  it("parses a completed payload", () => {
    expect(parseTranscriptionWebhook('{"transcript_id":"t_1","status":"completed"}'))
      .toEqual({ transcriptId: "t_1", status: "completed" });
  });
  it("returns null on garbage", () => {
    expect(parseTranscriptionWebhook("not json")).toBeNull();
    expect(parseTranscriptionWebhook('{"status":"completed"}')).toBeNull();
  });
});
```
(Export `parseTranscriptionWebhook` from `index.ts` for the test.)

- [ ] **Step 4: Run** — `cd worker && npm test`. **Commit** — `feat(worker): AssemblyAI completion webhook -> received + enrichment handoff`.

---

### Task 7: Reconciliation sweep for missed webhooks (pg_cron + pg_net)

**Files:**
- Create: `supabase/migrations/20260724000004_transcription_reconcile.sql`
- Modify: `worker/src/index.ts` (add `POST /internal/reconcile-transcription` invoked by cron, OR do it fully in SQL via pg_net — choose SQL if simpler)

**Interfaces — Produces:** a scheduled job that fails `transcribing` entries older than a hard timeout and (optionally) re-checks AssemblyAI for ones in a grace window.

- [ ] **Step 1: Minimal safe version — timeout-fail via pg_cron** (no external call; the webhook/worker own the happy path, cron is the backstop):

```sql
-- Backstop for missed AssemblyAI webhooks: fail entries stuck in 'transcribing'
-- past a hard timeout so their card doesn't hang forever. A tighter version could
-- pg_net-poll AssemblyAI in a grace window first; start with the timeout backstop.
create or replace function public.reconcile_stuck_transcriptions(p_timeout interval default interval '20 minutes')
returns integer language sql security definer set search_path = public as $$
  with stuck as (
    update public.entries
      set status = 'failed',
          analysis_error = 'Transcription timed out. Please try again.'
      where status = 'transcribing'
        and updated_at < now() - p_timeout
      returning id
  )
  select count(*)::int from stuck;
$$;

-- Run every 5 minutes.
select cron.schedule(
  'reconcile-stuck-transcriptions',
  '*/5 * * * *',
  $$ select public.reconcile_stuck_transcriptions() $$
);
```

- [ ] **Step 2: Apply + lint**

```bash
supabase db reset
npx --yes squawk-cli --config .squawk.toml supabase/migrations/20260724000004_transcription_reconcile.sql
```

- [ ] **Step 3: (Optional, later) grace-window poll** — before the hard-fail, `pg_net` GET `https://api.eu.assemblyai.com/v2/transcript/{id}` for entries 2–20 min old whose `entries.transcript_provider_id` is non-null, completing them if AssemblyAI says `completed`. Defer unless missed-webhook rate proves it necessary; the timeout backstop prevents hung cards regardless.

- [ ] **Step 4: Commit** — `feat(db): pg_cron reconciliation for stuck transcribing entries`.

---

## Manual verification (needs a deployed worker + AssemblyAI key + flags ON client)

- [ ] Long cloud take → client uploads to `entry-audio` → `submit_audio_entry` → entry `transcribing` → worker submits to AssemblyAI + object deleted → webhook → `received` → enrichment → `enriched`.
- [ ] Object is gone from the bucket within seconds of the worker picking up the job.
- [ ] Kill the webhook (bad secret) → reconciliation fails the entry after the timeout.
- [ ] `submit_audio_entry` respects the trial/quota gate identically to `submit_entry`.

## Out of scope (this plan)

Client changes (separate plan `2026-07-24-transcription-phase4-client.md`); App Privacy/BAA/consent-copy updates (ops/legal); diarization / non-English; raising the recording cap.

## Self-Review

- **Spec coverage:** §3 units → B1–B7; §5.2 backend → B1/B2/B3/B5; §5.3 webhook → B6; §5.4 reconciliation → B7; §2 compliance → out-of-scope note. ✓
- **Type/name consistency:** `transcription` queue name, `submit_audio_entry(text,numeric,uuid)`, `processTranscription`, `drainTranscription`, `x-transcription-secret` header, `entry-audio` bucket used identically across tasks. ✓
- **Known lookups called out (not placeholders):** latest `submit_entry` signature (B3 Step 1); whether to stash the transcript id in `pipeline_jobs.stage` vs a new column (B5 note, carried to B6/B7); real `user_id` on the `entry_pipeline` handoff (B6 note). ✓
