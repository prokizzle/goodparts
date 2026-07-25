# Cloud Transcription (Phase 2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax. **This plan spans TWO repos** — the app (`goodparts`, current dir) and the backend (`../feeling-mindful-supabase`). Each repo's tasks commit in that repo.

**Goal:** Add the `cloudAssemblyAI` transcription engine — a new Supabase `transcribe` Edge Function (holds the key, upload→transcribe→**discard**, no audio at rest) plus the client-side `Transcriber` impl — wired in **behind an off-by-default flag** so nothing ships to users until Phase 3/4.

**Architecture:** The app's `cloudAssemblyAITranscriber.transcribe(wavUri)` reads the WAV, calls `supabase.functions.invoke('transcribe', ...)`, and returns text — same `Transcriber` port shipped in Phase 1, so `recording.ts` needs one new `switch` case only. The Edge Function proxies AssemblyAI's batch API (EU endpoint): `POST /v2/upload` → `POST /v2/transcript` → poll `GET /v2/transcript/{id}` → return `text` → `DELETE /v2/transcript/{id}` (discard). Engine selection stays whisper unless `EXPO_PUBLIC_CLOUD_TRANSCRIBE === 'true'`, so this phase is **zero user-facing behavior change**.

**Tech Stack:** App: Expo SDK 57, RN 0.86, TS 6, `supabase-js`, Jest. Backend: Supabase Edge Functions, **Deno 2**, `npm:@supabase/supabase-js@2.45.0`, AssemblyAI batch API.

## Global Constraints

- **Provider:** AssemblyAI Universal-2, **EU endpoint** `https://api.eu.assemblyai.com`, `language_code: 'en'`. Base URL is a single constant — no hardcoded hosts elsewhere.
- **Key management:** `ASSEMBLYAI_API_KEY` lives ONLY in the Edge Function env (`Deno.env.get`) — never in the app, the DB, or git. The app authenticates to the Edge Function with the caller's Supabase JWT (RLS-scoped), exactly like `suggest-part-names`.
- **No audio at rest:** after fetching the transcript text, the function MUST `DELETE /v2/transcript/{id}` (removes AssemblyAI's stored transcript + audio). The uploaded audio is transient on AssemblyAI and never persisted in Supabase Storage.
- **Off-by-default flag:** the `cloudAssemblyAI` engine is selectable ONLY when `EXPO_PUBLIC_CLOUD_TRANSCRIBE === 'true'`. Default (unset/any other value) → whisper, unchanged. Phase 3 replaces the flag with the user's onboarding choice.
- **Edge Function structure (match `suggest-part-names`):** `index.ts` = `Deno.serve(handler)`; all logic + pure helpers in `handler.ts`; unit tests in `index.test.ts` importing the pure helpers WITHOUT starting a server. CORS block copied. Pin `npm:@supabase/supabase-js@2.45.0`.
- **App coverage:** `coverageThreshold` is 100% on collected `.ts`. `src/services/transcription/*.ts` is collected → 100% required. Keep the network/`supabase.functions.invoke` glue in a thin file and factor the testable logic (request shaping, response parsing, base64) into pure functions with 100% tests. If a file is unavoidably all-glue, add it to `collectCoverageFrom`'s ignore list in `package.json` with a one-line justification — but prefer extracting pure helpers.
- **Backend tests:** run with `deno test` (match how `suggest-part-names/index.test.ts` is run in that repo's CI — check `../feeling-mindful-supabase/.github` / `AGENTS.md`).
- TypeScript: no `any`; `interface` for shapes, `type` for unions.

## Prerequisites (human — needed to RUN, not to build/test)

- An **AssemblyAI account + API key** with the **EU region** enabled and **zero-retention** configured; the **self-serve HIPAA BAA** signed if the legal PHI call (doc §3a) requires it.
- `supabase secrets set ASSEMBLYAI_API_KEY=…` for the project (`goodparts-prod`).
- These gate ENABLING the flag, not building/merging this phase. Tasks below are fully buildable + testable with a mocked provider.

---

### Task 1: AssemblyAI request/response pure helpers (Edge Function)

**Repo:** `../feeling-mindful-supabase`

**Files:**
- Create: `supabase/functions/transcribe/handler.ts` (pure helpers only in this task)
- Test: `supabase/functions/transcribe/index.test.ts`

**Interfaces:**
- Produces: `const ASSEMBLYAI_BASE = 'https://api.eu.assemblyai.com'`; `function uploadRequest(key: string, audio: Uint8Array): { url: string; init: RequestInit }`; `function createTranscriptRequest(key: string, uploadUrl: string): { url: string; init: RequestInit }`; `function pollUrl(id: string): string`; `function deleteRequest(key: string, id: string): { url: string; init: RequestInit }`; `type TranscriptStatus = 'queued' | 'processing' | 'completed' | 'error'`; `function parseTranscriptText(body: unknown): { status: TranscriptStatus; text: string | null; error: string | null }`.

- [ ] **Step 1: Write the failing test**

```typescript
// supabase/functions/transcribe/index.test.ts
import { assertEquals } from 'jsr:@std/assert';
import {
  ASSEMBLYAI_BASE,
  uploadRequest,
  createTranscriptRequest,
  pollUrl,
  deleteRequest,
  parseTranscriptText,
} from './handler.ts';

Deno.test('ASSEMBLYAI_BASE is the EU endpoint', () => {
  assertEquals(ASSEMBLYAI_BASE, 'https://api.eu.assemblyai.com');
});

Deno.test('uploadRequest posts raw bytes with the key', () => {
  const bytes = new Uint8Array([1, 2, 3]);
  const { url, init } = uploadRequest('k-123', bytes);
  assertEquals(url, 'https://api.eu.assemblyai.com/v2/upload');
  assertEquals(init.method, 'POST');
  assertEquals((init.headers as Record<string, string>).authorization, 'k-123');
  assertEquals(init.body, bytes);
});

Deno.test('createTranscriptRequest sends english audio_url json', () => {
  const { url, init } = createTranscriptRequest('k-123', 'https://cdn/audio');
  assertEquals(url, 'https://api.eu.assemblyai.com/v2/transcript');
  assertEquals(init.method, 'POST');
  const headers = init.headers as Record<string, string>;
  assertEquals(headers.authorization, 'k-123');
  assertEquals(headers['content-type'], 'application/json');
  assertEquals(JSON.parse(init.body as string), {
    audio_url: 'https://cdn/audio',
    language_code: 'en',
  });
});

Deno.test('pollUrl targets the transcript by id', () => {
  assertEquals(pollUrl('t-9'), 'https://api.eu.assemblyai.com/v2/transcript/t-9');
});

Deno.test('deleteRequest DELETEs the transcript (discard)', () => {
  const { url, init } = deleteRequest('k-123', 't-9');
  assertEquals(url, 'https://api.eu.assemblyai.com/v2/transcript/t-9');
  assertEquals(init.method, 'DELETE');
  assertEquals((init.headers as Record<string, string>).authorization, 'k-123');
});

Deno.test('parseTranscriptText reads a completed transcript', () => {
  assertEquals(parseTranscriptText({ status: 'completed', text: 'hello world' }), {
    status: 'completed',
    text: 'hello world',
    error: null,
  });
});

Deno.test('parseTranscriptText surfaces an error status', () => {
  assertEquals(parseTranscriptText({ status: 'error', error: 'bad audio' }), {
    status: 'error',
    text: null,
    error: 'bad audio',
  });
});

Deno.test('parseTranscriptText treats an unknown/malformed body as an error', () => {
  assertEquals(parseTranscriptText(null).status, 'error');
  assertEquals(parseTranscriptText({ status: 'weird' }).status, 'error');
});

Deno.test('parseTranscriptText passes through queued/processing', () => {
  assertEquals(parseTranscriptText({ status: 'queued' }).status, 'queued');
  assertEquals(parseTranscriptText({ status: 'processing' }).status, 'processing');
});
```

- [ ] **Step 2: Run test to verify it fails**

Run (from `../feeling-mindful-supabase`): `deno test supabase/functions/transcribe/index.test.ts`
Expected: FAIL — cannot find `./handler.ts`.

- [ ] **Step 3: Write the pure helpers**

```typescript
// supabase/functions/transcribe/handler.ts
// GoodParts cloud transcription proxy (Phase 2). Holds ASSEMBLYAI_API_KEY server-side;
// upload -> transcript -> poll -> return text -> DELETE (no audio at rest). EU endpoint.
export const ASSEMBLYAI_BASE = 'https://api.eu.assemblyai.com';

export type TranscriptStatus = 'queued' | 'processing' | 'completed' | 'error';

export function uploadRequest(key: string, audio: Uint8Array): { url: string; init: RequestInit } {
  return {
    url: `${ASSEMBLYAI_BASE}/v2/upload`,
    init: { method: 'POST', headers: { authorization: key }, body: audio },
  };
}

export function createTranscriptRequest(
  key: string,
  uploadUrl: string,
): { url: string; init: RequestInit } {
  return {
    url: `${ASSEMBLYAI_BASE}/v2/transcript`,
    init: {
      method: 'POST',
      headers: { authorization: key, 'content-type': 'application/json' },
      body: JSON.stringify({ audio_url: uploadUrl, language_code: 'en' }),
    },
  };
}

export function pollUrl(id: string): string {
  return `${ASSEMBLYAI_BASE}/v2/transcript/${id}`;
}

export function deleteRequest(key: string, id: string): { url: string; init: RequestInit } {
  return {
    url: `${ASSEMBLYAI_BASE}/v2/transcript/${id}`,
    init: { method: 'DELETE', headers: { authorization: key } },
  };
}

export function parseTranscriptText(
  body: unknown,
): { status: TranscriptStatus; text: string | null; error: string | null } {
  const obj = (body ?? {}) as Record<string, unknown>;
  const status = obj.status;
  if (status === 'completed') {
    return { status, text: typeof obj.text === 'string' ? obj.text : '', error: null };
  }
  if (status === 'queued' || status === 'processing') {
    return { status, text: null, error: null };
  }
  const error = typeof obj.error === 'string' ? obj.error : 'unknown transcription error';
  return { status: 'error', text: null, error };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `deno test supabase/functions/transcribe/index.test.ts`
Expected: PASS (all cases).

- [ ] **Step 5: Commit** (in `../feeling-mindful-supabase`)

```bash
git add supabase/functions/transcribe/handler.ts supabase/functions/transcribe/index.test.ts
git commit -m "feat(transcribe): AssemblyAI request/response pure helpers"
```

---

### Task 2: The `transcribe` Edge Function handler + entrypoint

**Repo:** `../feeling-mindful-supabase`

**Files:**
- Modify: `supabase/functions/transcribe/handler.ts` (add the `handler` + a pure `pollPlan` helper)
- Create: `supabase/functions/transcribe/index.ts`
- Test: `supabase/functions/transcribe/index.test.ts` (add `pollPlan` cases)

**Interfaces:**
- Consumes: everything from Task 1.
- Produces: `function pollPlan(attempt: number): { done: boolean; delayMs: number }`; `const handler: (req: Request) => Promise<Response>`.

- [ ] **Step 1: Write the failing test for the poll backoff plan**

```typescript
// append to supabase/functions/transcribe/index.test.ts
import { pollPlan } from './handler.ts';

Deno.test('pollPlan backs off and gives up after the cap', () => {
  // A 30-min entry can take ~30-60s; poll up to ~90s total.
  assertEquals(pollPlan(0).done, false);
  assertEquals(pollPlan(0).delayMs, 2000);
  assertEquals(pollPlan(1).delayMs, 3000);
  assertEquals(pollPlan(29).done, false);
  assertEquals(pollPlan(30).done, true); // give up
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `deno test supabase/functions/transcribe/index.test.ts`
Expected: FAIL — `pollPlan` not exported.

- [ ] **Step 3: Add `pollPlan` + the `handler`**

```typescript
// add to supabase/functions/transcribe/handler.ts
import { createClient } from 'npm:@supabase/supabase-js@2.45.0';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MAX_POLLS = 30;
const POLL_MIN_MS = 2000;
const POLL_MAX_MS = 5000;

/** Bounded poll cadence: linearly ramps POLL_MIN_MS→POLL_MAX_MS, gives up after MAX_POLLS. */
export function pollPlan(attempt: number): { done: boolean; delayMs: number } {
  if (attempt >= MAX_POLLS) return { done: true, delayMs: 0 };
  return { done: false, delayMs: Math.min(POLL_MIN_MS + attempt * 1000, POLL_MAX_MS) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function jsonError(status: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...CORS, 'content-type': 'application/json' },
  });
}

export const handler = async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return jsonError(405, 'method not allowed');

  // Auth: forward the caller's JWT to an RLS-scoped client purely to VERIFY the user
  // (mirrors suggest-part-names). A bad/absent token → 401 before we spend provider credits.
  const authHeader = req.headers.get('Authorization') ?? '';
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_ANON_KEY')!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: userData, error: userErr } = await supabase.auth.getUser();
  if (userErr || !userData?.user) return jsonError(401, 'unauthorized');

  const key = Deno.env.get('ASSEMBLYAI_API_KEY');
  if (!key) return jsonError(500, 'transcription is not configured');

  const audio = new Uint8Array(await req.arrayBuffer());
  if (audio.byteLength === 0) return jsonError(400, 'empty audio');

  // 1) upload
  const up = uploadRequest(key, audio);
  const upRes = await fetch(up.url, up.init);
  if (!upRes.ok) return jsonError(502, `upload failed (${upRes.status})`);
  const uploadUrl = (await upRes.json()).upload_url as string;

  // 2) create transcript
  const cr = createTranscriptRequest(key, uploadUrl);
  const crRes = await fetch(cr.url, cr.init);
  if (!crRes.ok) return jsonError(502, `transcript create failed (${crRes.status})`);
  const id = (await crRes.json()).id as string;

  // 3) poll
  try {
    for (let attempt = 0; ; attempt++) {
      const plan = pollPlan(attempt);
      if (plan.done) return jsonError(504, 'transcription timed out');
      await sleep(plan.delayMs);
      const pRes = await fetch(pollUrl(id), { headers: { authorization: key } });
      const parsed = parseTranscriptText(await pRes.json());
      if (parsed.status === 'completed') {
        return new Response(JSON.stringify({ text: parsed.text ?? '' }), {
          headers: { ...CORS, 'content-type': 'application/json' },
        });
      }
      if (parsed.status === 'error') return jsonError(502, `transcription failed: ${parsed.error}`);
    }
  } finally {
    // 4) discard — remove AssemblyAI's stored transcript + audio regardless of outcome.
    await fetch(deleteRequest(key, id).url, deleteRequest(key, id).init).catch(() => {});
  }
};
```

```typescript
// supabase/functions/transcribe/index.ts
import { handler } from './handler.ts';

Deno.serve(handler);
```

- [ ] **Step 4: Run tests to verify pass**

Run: `deno test supabase/functions/transcribe/index.test.ts`
Expected: PASS (pure helpers + `pollPlan`; the `handler`'s network path is integration-covered later — the pure poll/parse/request builders are the unit surface).

- [ ] **Step 5: Commit**

```bash
git add supabase/functions/transcribe/handler.ts supabase/functions/transcribe/index.ts supabase/functions/transcribe/index.test.ts
git commit -m "feat(transcribe): AssemblyAI proxy edge function (upload/poll/discard, JWT-scoped)"
```

---

### Task 3: Client `cloudAssemblyAI` Transcriber impl

**Repo:** `goodparts` (current dir)

**Files:**
- Create: `src/services/transcription/cloudAssemblyAI.ts`
- Test: `src/services/transcription/__tests__/cloudAssemblyAI.test.ts`

**Interfaces:**
- Consumes: `Transcriber`, `TranscribeOptions` from `./types`; `supabase` client from `../../supabase/config`; `FileSystem` (`expo-file-system/legacy`) to read the WAV.
- Produces: `function parseTranscribeResponse(data: unknown, error: unknown): string` (pure); `const cloudAssemblyAITranscriber: Transcriber`.

- [ ] **Step 1: Write the failing test (pure response parser)**

```typescript
// src/services/transcription/__tests__/cloudAssemblyAI.test.ts
import { parseTranscribeResponse } from '../cloudAssemblyAI';

describe('parseTranscribeResponse', () => {
  it('returns the transcript text on success', () => {
    expect(parseTranscribeResponse({ text: 'hello world' }, null)).toBe('hello world');
  });

  it('returns empty string when the transcript is blank', () => {
    expect(parseTranscribeResponse({ text: '' }, null)).toBe('');
  });

  it('throws the friendly message when the function returned an error', () => {
    expect(() => parseTranscribeResponse(null, { message: 'boom' })).toThrow(
      'The voice transcription service is unavailable. Please try again.',
    );
  });

  it('throws when the response has no text field', () => {
    expect(() => parseTranscribeResponse({ notText: 1 }, null)).toThrow(
      'The voice transcription service is unavailable. Please try again.',
    );
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/services/transcription/__tests__/cloudAssemblyAI.test.ts`
Expected: FAIL — cannot find `../cloudAssemblyAI`.

- [ ] **Step 3: Write the impl**

```typescript
// src/services/transcription/cloudAssemblyAI.ts
import * as FileSystem from 'expo-file-system/legacy';
import { supabase } from '../../supabase/config';
import type { Transcriber, TranscribeOptions } from './types';

const UNAVAILABLE = 'The voice transcription service is unavailable. Please try again.';

/** Pure: turn the Edge Function's `{data,error}` into transcript text or throw a
 *  stable, user-facing message (recording flow feeds a thrown .message into card copy). */
export function parseTranscribeResponse(data: unknown, error: unknown): string {
  if (error) throw new Error(UNAVAILABLE);
  const text = (data as { text?: unknown } | null)?.text;
  if (typeof text !== 'string') throw new Error(UNAVAILABLE);
  return text;
}

/**
 * Cloud transcription via the Supabase `transcribe` Edge Function (AssemblyAI proxy,
 * upload→transcribe→discard). No local model; prepare/isReady/release are trivially ready.
 */
export const cloudAssemblyAITranscriber: Transcriber = {
  id: 'cloudAssemblyAI',
  isReady: () => Promise.resolve(true),
  prepare: () => Promise.resolve(),
  release: () => {},
  transcribe: async (wavUri: string, _opts: TranscribeOptions): Promise<string> => {
    const base64 = await FileSystem.readAsStringAsync(wavUri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const { data, error } = await supabase.functions.invoke('transcribe', {
      body: bytes,
      headers: { 'content-type': 'application/octet-stream' },
    });
    return parseTranscribeResponse(data, error);
  },
};
```

Note for the implementer: `src/services/transcription/cloudAssemblyAI.ts` mixes a pure helper with native/`supabase` glue. Only `parseTranscribeResponse` is unit-testable; the `transcribe` method is glue. To keep the 100% coverage bar, add `!src/services/transcription/cloudAssemblyAI.ts` to `collectCoverageFrom` in `package.json` **only if** the glue can't be covered — but FIRST try: the pure `parseTranscribeResponse` is exported and tested, and the rest is native glue; if jest can't reach the glue, exclude the file and keep a sibling `cloudAssemblyAIParse.ts` for the pure part. Decide based on whether the test run reports the glue as uncovered. Report which path you took.

- [ ] **Step 4: Run tests + typecheck**

Run: `npx jest src/services/transcription/__tests__/cloudAssemblyAI.test.ts` → PASS.
Run: `npm run typecheck` → clean.
Run: `npm run test:ci` → PASS; global 100% threshold met (via the pure-helper test + any coverage-exclusion you justified).

- [ ] **Step 5: Commit** (in `goodparts`)

```bash
git add src/services/transcription/cloudAssemblyAI.ts src/services/transcription/__tests__/cloudAssemblyAI.test.ts package.json
git commit -m "feat(transcription): cloudAssemblyAI Transcriber impl (Supabase transcribe proxy)"
```

---

### Task 4: Flag-gate the engine + wire it into the registry and recording.ts

**Repo:** `goodparts`

**Files:**
- Modify: `src/services/transcription/registry.ts` (add cloudAssemblyAI to IMPLEMENTED only when the flag is on)
- Test: `src/services/transcription/__tests__/registry.test.ts` (flag on/off cases)
- Modify: `src/services/recording.ts` (`getActiveTranscriber` switch: add the cloudAssemblyAI case)

**Interfaces:**
- Consumes: `cloudAssemblyAITranscriber` from `./cloudAssemblyAI`; `activeTranscriberId` from `./registry`.
- Produces: `function cloudTranscriptionEnabled(): boolean` (reads `process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE === 'true'`); updated `activeTranscriberId` gating.

- [ ] **Step 1: Write the failing test**

```typescript
// add to src/services/transcription/__tests__/registry.test.ts
import { activeTranscriberId, cloudTranscriptionEnabled } from '../registry';

describe('cloud flag gating', () => {
  const orig = process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE;
  afterEach(() => { process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = orig; });

  it('cloudTranscriptionEnabled reflects the env flag', () => {
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    expect(cloudTranscriptionEnabled()).toBe(true);
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'false';
    expect(cloudTranscriptionEnabled()).toBe(false);
    delete process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE;
    expect(cloudTranscriptionEnabled()).toBe(false);
  });

  it('keeps the stored cloud choice only when the flag is on', () => {
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'true';
    expect(activeTranscriberId('cloudAssemblyAI')).toBe('cloudAssemblyAI');
  });

  it('ignores the stored cloud choice when the flag is off (default whisper)', () => {
    process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE = 'false';
    expect(activeTranscriberId('cloudAssemblyAI')).toBe('whisperOnDevice');
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx jest src/services/transcription/__tests__/registry.test.ts`
Expected: FAIL — `cloudTranscriptionEnabled` not exported; cloud choice not yet honoured.

- [ ] **Step 3: Update the registry**

```typescript
// src/services/transcription/registry.ts
import type { TranscriberId } from './types';
import { resolveTranscriberId } from './transcriberConfig';

/** Cloud transcription ships dark: selectable only when the build flag is on.
 *  Phase 3 replaces this with the user's onboarding choice + Settings toggle. */
export function cloudTranscriptionEnabled(): boolean {
  return process.env.EXPO_PUBLIC_CLOUD_TRANSCRIBE === 'true';
}

function implemented(): readonly TranscriberId[] {
  return cloudTranscriptionEnabled()
    ? ['whisperOnDevice', 'cloudAssemblyAI']
    : ['whisperOnDevice'];
}

/** The active engine id given an optional stored user choice — gated by what is
 *  actually implemented AND enabled. */
export function activeTranscriberId(storedChoice?: string | null): TranscriberId {
  return resolveTranscriberId(storedChoice, implemented());
}
```

- [ ] **Step 4: Add the recording.ts switch case**

In `src/services/recording.ts`, import the impl and extend `getActiveTranscriber`:

```typescript
import { cloudAssemblyAITranscriber } from './transcription/cloudAssemblyAI';
// ...
function getActiveTranscriber(): Transcriber {
  switch (activeTranscriberId()) {
    case 'cloudAssemblyAI':
      return cloudAssemblyAITranscriber;
    case 'whisperOnDevice':
    default:
      return whisperTranscriber;
  }
}
```

- [ ] **Step 5: Run tests + typecheck**

Run: `npm run typecheck` → clean.
Run: `npm run test:ci` → PASS; `registry.ts` still 100% (new branches covered by Step 1's flag-on/off tests); global threshold met. With the flag unset (the CI/default env), `getActiveTranscriber()` still returns whisper — **zero behavior change**.

- [ ] **Step 6: Commit**

```bash
git add src/services/transcription/registry.ts src/services/transcription/__tests__/registry.test.ts src/services/recording.ts
git commit -m "feat(transcription): flag-gate cloudAssemblyAI engine (off by default)"
```

---

## Manual verification (after Task 4, needs the prerequisites)

- [ ] `supabase functions deploy transcribe` (in `../feeling-mindful-supabase`); `supabase secrets set ASSEMBLYAI_API_KEY=…`.
- [ ] Build a dev client with `EXPO_PUBLIC_CLOUD_TRANSCRIBE=true`; record a short entry → confirm it transcribes via the cloud path (check function logs: upload→transcript→delete; no audio retained).
- [ ] Build WITHOUT the flag → confirm it still uses on-device whisper (download + transcribe), unchanged.
- [ ] Record a long (~5-min) entry with the flag on → confirm the poll completes and text returns.

## Out of scope (later phases — see docs/transcription-redesign.md §9)

- **Phase 2 port-completion (do FIRST or alongside):** route `startRecording`'s record-time warm + the drain pre-flight gate through `getActiveTranscriber()` so the cloud engine doesn't trigger a whisper download at record time (flagged by the Phase 1 whole-branch review; see §9 note). Without this, a flag-on build would still init whisper at record time.
- Phase 3: onboarding engine-select step + Settings toggle → replace the flag with the stored user choice (`activeTranscriberId(storedChoice)`).
- Phase 4: App Privacy relabel + consent gate + copy + BAA (HARD gate before the flag can ship on).
- Long-audio server-side segmentation (Voicenotes subnote pattern) if single-request limits are hit.

## Self-Review

- **Spec coverage:** doc §5 (Edge Function proxy, upload→transcribe→discard, key server-side, JWT auth) → Tasks 1-2. doc §4 (`cloudAssemblyAI` Transcriber impl) → Task 3. doc §9.2 ("behind a flag") → Task 4. Provider = AssemblyAI EU (§2/§3a) → Global Constraints + Task 1. ✓
- **Placeholders:** none — every step has complete code. The one judgment point (Task 3 coverage-exclusion vs pure-helper split) is explicitly decided by an observable test result, not left vague. ✓
- **Type consistency:** `Transcriber`/`TranscribeOptions`/`TranscriberId` match Phase 1's shipped types; `activeTranscriberId(storedChoice?)` signature preserved (Task 4 only changes its internal `available` source); `parseTranscribeResponse`/`parseTranscriptText`/`pollPlan`/request-builder signatures consistent across their tasks. ✓
- **Cross-repo:** Tasks 1-2 commit in `../feeling-mindful-supabase`; Tasks 3-4 in `goodparts`. Each task names its repo. ✓
