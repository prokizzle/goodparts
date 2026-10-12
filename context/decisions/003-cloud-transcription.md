# 003 — Cloud Transcription via AssemblyAI

> **Superseded in part by GOO-1082 (2026-10-12).** The Gating paragraph's second condition is
> gone. With the Firebase fallback removed, `cloudTranscriptionEnabled()` checks only
> `EXPO_PUBLIC_CLOUD_TRANSCRIBE === 'true'`. The rest of this decision stands.

## Context

[On-device whisper](002-on-device-transcription.md) is the production default, and it
costs the user a ~148 MB one-time download before their first entry can be transcribed,
plus on-device compute proportional to take length. A second engine was added to trade
that away for speed and accuracy, for users willing to send audio off-device.

Two things make this more than swapping an API call:

- Journal audio is the material [privacy controls](../intent/feature-privacy-controls.md)
  exist to protect, so an off-device path needs an explicit user choice and consent, not
  a silent default.
- Takes run up to 30 minutes. A synchronous request/response transcription cannot cover
  that range — the Supabase Edge Function's in-request poll budget is roughly 114 s.

## Decision

Add a second `Transcriber` implementation, `cloudAssemblyAI`
(`src/services/transcription/cloudAssemblyAI.ts`), behind the same port whisper
implements, and route a take through **one of two transports** by duration.

**Gating.** Cloud ships dark. `cloudTranscriptionEnabled()` in
`src/services/transcription/registry.ts` requires *both*
`EXPO_PUBLIC_CLOUD_TRANSCRIBE === 'true'` and `EXPO_PUBLIC_USE_SUPABASE === 'true'` —
the [Firebase fallback path](004-backend-supabase-over-firebase.md) has no Edge
Function, Storage bucket, or Realtime channel for cloud transcription to use.

**Engine selection.** `activeTranscriberId()` composes the flag gate with the user's
stored preference through the pure `resolveEffectiveEngine()`
(`src/services/transcriptionPreferenceState.ts`):

- flags off ⇒ always `whisperOnDevice`;
- an explicit on-device choice always wins;
- otherwise cloud is the default when enabled.

Consent is just-in-time and persisted: `shouldPromptCloudConsent()` fires only when the
resolved engine is cloud and `cloudConsentGrantedAt` is null. `TranscriptionConsentModal`
is the residual safety net; onboarding and Settings are the primary consent surfaces.

**Short takes — synchronous.** Below `ASYNC_TRANSCRIPTION_THRESHOLD_SEC` (180 s,
`src/services/transcription/asyncTranscriptionState.ts`), `cloudAssemblyAI.transcribe()`
reads the completed WAV, hands it to the Supabase `transcribe` Edge Function as an
`ArrayBuffer` body with `content-type: application/octet-stream`, and returns the
transcript. The rest of the flow is then identical to whisper's: the same background
queue saves the same text entry.

**Long takes — asynchronous.** At or above the threshold,
`shouldUseAsyncTranscription()` sends the job down a different path in
`drainTranscriptions`:

1. `createEntryAudioUploadUrl(storageObjectKey(job))` mints a signed upload URL into the
   private `entry-audio` bucket under the caller's own `{uid}/…` prefix, with the uid
   derived from the session rather than passed in.
2. The WAV is PUT straight from disk with `expo-file-system`'s `uploadAsync`
   (`BINARY_CONTENT`), which streams natively and never materializes the file in the JS
   heap.
3. `submit_audio_entry` admits an **audio-first** entry — there is no local transcript
   to submit. The server-side worker transcribes and the result arrives through the
   entry's own [pipeline](../intent/feature-pipeline-visibility.md) via Realtime, moving
   through `transcribing` and on to `enriched`.

Both legs share one `UPLOAD_TIMEOUT_MS` (10 minutes) budget, and the whole async leg
runs inside the same single-flight lock as local transcription so an unbounded upload
cannot wedge later queued jobs.

**Failure handling.** Every failure mode in the sync path (file read, decode, network,
parse) collapses to one stable user-facing message via `parseTranscribeResponse` — no
network or vendor string leaks into card copy. On the async path, if the upload succeeds
but the admit fails, the orphaned Storage object is deleted only when the failure
*proves* no entry was created; see
[fail-safe destructive gating](../knowledge/patterns/fail-safe-destructive-gating.md).

The provider account, region, and the `transcribe` Edge Function itself live in the
separate `feeling-mindful-supabase` repo; this repo holds only the client half.

## Rationale

- **AssemblyAI over the alternatives**: EU hosting, zero retention, a self-serve BAA,
  and a lower per-hour price than the providers compared against it.
- **Proxy through an Edge Function rather than calling the provider directly.** The
  client never holds a provider API key — it invokes a Supabase function with the
  session it already has. Rotating the key or changing provider is a server-side change.
- **Two transports rather than one.** An always-async path would add a Storage
  round-trip and a pipeline hop to a 20-second take; an always-sync path cannot finish a
  20-minute one inside the function's poll budget. Splitting at 180 s keeps short takes
  inside the sync budget with margin. The threshold is explicitly tunable and marked
  as needing validation against real provider latency before the flags are flipped on.
- **Dual-flag gate.** Cloud transcription is only coherent on the Supabase backend, and
  it should not be reachable at all until compliance work clears, so the default is
  off in production.
- **Explicit on-device choice wins over the cloud default.** Once a user has said
  "keep it on my device", no flag flip or default change should quietly move their
  audio off it.
- **Same `Transcriber` port.** The queue, retry, offline deferral, and idempotency logic
  in `recording.ts` are engine-agnostic; adding cloud changed the selector, not the
  worker.

## Alternatives Considered

- **Cloud only, dropping whisper.** Removes the 148 MB download and the on-device
  compute, but makes the privacy default worse for everyone and leaves the app useless
  offline. Rejected — on-device stays the default.
- **A single synchronous cloud path for every length.** Simplest, but bounded by the
  Edge Function's ~114 s in-request poll, which cannot cover the 30-minute cap.
- **Uploading the WAV as bytes through `supabase-js`.** This is what the async path
  originally did: read the file to base64, decode to a `Uint8Array`, hand it to
  `upload()`. For a 30-minute take that held a ~76 MB base64 string and a ~57 MB byte
  array alive at once — an OOM risk on mid-range Android, on exactly the long recordings
  the async path exists to serve. Replaced with the native streaming upload.
- **Calling AssemblyAI directly from the device.** Would put a provider key in the app
  bundle.
- **Defaulting cloud on without consent.** Rejected; consent is recorded before the
  first cloud upload.

## Outcomes

- Cloud is implemented, tested, and unreachable in production builds — both flags are
  off, so `activeTranscriberId()` resolves to whisper.
- The `entry-audio` bucket is transient by contract: the worker deletes each object once
  it has handed the audio to the provider. That contract only covers objects an admitted
  entry references, which is why the client cleans up orphans itself.
- Passing a `Uint8Array` as an Edge Function body silently JSON-serialized it to
  `{"0":82,"1":73,…}` and the provider rejected the upload as ASCII text. The body must
  be a real `ArrayBuffer`; a `content-type` header does not change how supabase-js
  serializes.
- `speechAnalyzerOnDevice` exists as a declared `TranscriberId` with no implementation,
  so the id space is shared by the selector and any future engine.

## Related

- [feature-voice-journaling](../intent/feature-voice-journaling.md)
- [feature-privacy-controls](../intent/feature-privacy-controls.md)
- [feature-pipeline-visibility](../intent/feature-pipeline-visibility.md)
- [002 — On-device transcription](002-on-device-transcription.md)
- [004 — Supabase over Firebase](004-backend-supabase-over-firebase.md)
- [009 — Submit idempotency](009-submit-idempotency.md)
- [Durable transcription queue](../knowledge/patterns/durable-transcription-queue.md)
- [Fail-safe destructive gating](../knowledge/patterns/fail-safe-destructive-gating.md)
- [Idempotent RPC](../knowledge/patterns/idempotent-rpc.md)

## Status

- **Created**: 2026-07-29 (Phase: Intent)
- **Status**: Accepted; gating amended 2026-10-12 (GOO-1082)
- **Note**: Documented from existing implementation

### GOO-654 disclosure amendment, 2026-09-19

Cloud disclosure includes downstream text analysis and a rights-request path. All grant
surfaces share that wording. Grants persist disclosure version `2026-09-19`; hydration rejects
old/unversioned or invalid timestamps so the recording-time prompt obtains a fresh grant.
This device-local record does not claim account-wide withdrawal or authorize old queued work.
See the [launch evidence checklist](../../../goodparts-web/GOO-654-LAUNCH.md).

Grants are per account (GOO-654 review), and server grants and withdrawals are per app as well
(GOO-836): a GoodParts withdrawal revokes GoodParts grants only, and another app's withdrawal
leaves this app's cloud consent standing. The record holds `cloudConsents` keyed by uid; the engine
choice stays device-wide. The record-time prompt reads the signed-in account's own grant, so a
second account on the device sees the disclosure and consents itself, and a queued take goes to
the cloud only on the grant of the owner stamped on it, never the session's. A take re-owned by a
proven merge (GOO-526) records `mergedFrom`, and the anonymous account's grant covers that take
only; the destination's own takes need its own grant. A current, session-less grant — one given on
this build while no session existed yet — is held unbound and claimed by the first account signed
in (RecordingProvider, on each uid change). This is **not** a migration path from the build before
this one: `main` never wrote `cloudConsentVersion`, and `parseTranscriptionPreference`/
`currentGrant` require an exact version match, so a genuinely pre-GOO-654 `cloudConsentGrantedAt`
is unversioned and is dropped as outdated, not read into the unbound slot. Every existing install
is re-prompted for the current disclosure; nothing carries a grant forward across that upgrade. A
take without its owner's current grant is parked, not failed, and drains when that grant is
written.

### GOO-878 disclosure amendment, 2026-10-01

The cloud disclosure wording changed to match the GOO-868 web pages:
- the transcription provider is "AssemblyAI's EU processing endpoint";
- "our AssemblyAI account is opted out of its model-training program", and we never use your journal to train AI, replacing "never used to train";
- deletion of our uploaded copy is best-effort.

Grants now persist disclosure version `2026-10-01` (`CLOUD_CONSENT_VERSION`). The exact-match rule above still applies, so a `2026-09-19` grant counts as outdated and the recording-time prompt asks again before the next cloud take. That re-prompt is intended: the disclosure a user agreed to has changed. Takes queued under an old grant are parked, not failed, until the new grant is written.

### Bedrock disclosure correction, 2026-10-01 (version kept)

The disclosure's analysis sentence named "Vercel AI Gateway and its listed inference providers".
The gateway was retired the same day (GOO-887), so it now names Supabase (storage), Google Cloud (our processing worker) and Amazon Bedrock
in us-east-1, with Bedrock's no-retention and no-invocation-logging settings in the web
subprocessor list's words.

`CLOUD_CONSENT_VERSION` stays `2026-10-01`; the text was corrected in place. That version had
reached no device: on 2026-10-01 the EAS `production` branch carried the GOO-878 text only in
updates for runtimes `697f86bb…` (iOS, group `01d602a0`) and `923b7593…` (Android, group
`7ca1ba75`), and the newest builds were iOS build 99 (runtime `90008b87…`, 2026-09-26) and
Android versionCode 16 (`7ac92430…`, 2026-09-16), so no binary could load those updates. No
user can have granted `2026-10-01` against the gateway wording, and build 100 brings one
re-prompt, not two. Had any build or reachable update shipped that wording, the version would
have been bumped instead.

### GOO-996 disclosure amendment, 2026-10-07

The worker moved from Google Cloud Run to AWS EC2 in us-east-1 (GOO-945 cutover, 2026-10-07), so
the disclosure's "processed by our worker on Google Cloud, and analysed by AI models on Amazon
Bedrock in the AWS US East (N. Virginia) region, us-east-1" now reads "processed by our worker and
analysed by AI models on Amazon Bedrock, both on Amazon Web Services (AWS) in the US East (N.
Virginia) region, us-east-1". One clause names AWS and the region once for both recipients.

Unlike the Bedrock correction above, the `2026-10-01` text reached devices, so
the version is bumped: `CLOUD_CONSENT_VERSION` is `2026-10-07` (strict re-consent, option A). The
exact-match rule makes every `2026-10-01` device grant and ledger row stop counting; cloud takes
are parked and the recording-time or queued prompt asks again. `20261007000100` seeds the new
version and retires `2026-10-01` for new grants; recorded `2026-10-01` rows stay live as
evidence (backend decision 023). This is JS under `src/` and `app/` only, so it reaches users by
OTA, and the re-prompt happens when that OTA loads, not when the migration applies.

### Layered consent amendment (GOO-1003), 2026-10-07

The cloud consent is now two layers. The grant screen shows `CLOUD_DISCLOSURE_TITLE` ("Transcribe
in the cloud?") and `CLOUD_DISCLOSURE_SUMMARY`, which names the categories of data (recordings,
journal text, derived mental-health insights), the purpose (transcribe, store and analyse), the
category of recipients ("our cloud service providers") and the withdrawal path ("Settings ›
Privacy & data"): the four items MHMD RCW 19.373.030(1)(c) asks the request itself to disclose,
with recipients as categories. "See details" opens `CLOUD_DISCLOSURE_FULL`, the `2026-10-07`
text word for word, which names each recipient. Only `CloudDisclosureNotice` renders the title
and summary, so the hashed text is the text every grant surface shows.

The person agrees on the summary screen, so a grant attests both layers: the ledger hash is
`sha256(CLOUD_DISCLOSURE_TEXT)`, the title, summary and full text joined by blank lines (the
pattern of goodparts-web's `SHARING_CONSENT_TEXT`). The link label, the full-text sheet title and
the button labels are chrome outside the hash. Any edit to the title, summary or full text needs a
new version. `CLOUD_CONSENT_VERSION` is `2026-10-08` (the UTC date the text was written), with
strict re-consent as in the GOO-996 amendment: every `2026-10-07` device grant and ledger row stops
counting, cloud takes are parked and the person is asked again on the new screen.
`20261008000010` seeds the new version and retires `2026-10-07` for new grants (backend decision
023). JS under `src/` and `app/` only, so it is OTA-safe.

### Rollback safety amendment, 2026-09-19

An unbound grant is serialized under its own `unboundCloudConsent` key, never as the legacy
top-level `cloudConsentGrantedAt` + `cloudConsentVersion` pair the build before per-account
consent reads. That build has no notion of per-account consent: it treats
`cloudConsentGrantedAt` as one device-wide grant covering whoever is signed in when it runs.
Writing an unbound grant back under that key — reachable whenever onboarding runs before any
session exists — would mean an OTA rollback to that build treats it as consent for **whatever
account happens to be live after the rollback**, not necessarily the account this build meant to
eventually bind it to, and without that account ever having seen the disclosure. **A rollback
past this change re-prompts every account for consent; it never silently carries one forward
to an account that has not seen the disclosure.** Reading a legacy `cloudConsentGrantedAt` stamp
is unaffected and stays read-only compatibility for genuinely older storage this build did not
itself write (a real pre-per-account install, or one written by an even older bundle after a
rollback past this one) — this build simply never writes that key again.

### Server consent ledger amendment (GOO-893), 2026-10-02

The cloud grant is no longer evidence held only on the device. Backend migration
`20261002000001_consent_ledger.sql` adds `public.consents` (one row per grant: account, kind,
app, disclosure version and hash, channel, client-claimed and server times, revocation) and the
registry `public.consent_disclosures`; backend decision 023 has the server side. On the device:

- **The grant is the outbox.** A grant now records the surface it was given on (`channel`:
  onboarding, settings, record prompt, queued prompt) and, once the ledger acknowledges it,
  `recorded: true`. A grant without that mark is sent to `grant_consent` under the key
  `cloud:<version>:<at>`, derived from the grant itself, so a resend is idempotent and there is no
  second queue. A grant from a bundle before the ledger is sent as `device_backfill`, with its
  original time (the server clamps it to the text's publication). Only the signed-in account's
  grant is sent; another account's waits for that account. Triggers: every uid change and every
  return to the foreground (`syncConsentLedger`, which restores first), every grant that lands,
  and every cloud take reaching the drain's consent gate. Eviction past 16 accounts drops acknowledged grants before unacknowledged ones.
- **Recording and uploads never wait on the ledger.** A failed send keeps the grant and retries on
  the next trigger; a database without the RPC is reported to Sentry once, and no ledger call is
  made again until the account changes or the app relaunches. The gate is
  unchanged: the device grant plus no active collection withdrawal. Making an upload wait for the
  acknowledgement was considered and left to the owner (PR "Needs Nick", D1).
- **Precedence.** An active withdrawal, then a server revoke, then a server grant, then a device
  grant. `processing_withdrawals` stays the only enforcement authority; the ledger is evidence.
- **Restore on sign-in or reinstall** (`reconcileWithLedger`), after the withdrawals are read:
  an active collection withdrawal drops the device grant; a live server row for EXACTLY
  `CLOUD_CONSENT_VERSION` (collection, app `goodparts`, not carried from a claimed journal)
  restores the grant at the server's time, acknowledged; any other version never restores, so the
  person is asked again; an acknowledged grant the server no longer holds live is dropped, as is
  an unacknowledged one a later revoke supersedes; an unacknowledged grant newer than any revoke is
  kept and sent. The engine `choice` stays device-wide and is never restored.
- **Withdrawal revokes; reinstatement does not re-grant.** A withdrawal of collection, from any
  door, revokes the account's live collection rows on the server, and the privacy screen drops the
  device grant when the person withdraws here. After a restore the next cloud take asks again, a
  fresh grant and a new row. A grant given before a withdrawal and sent after it (offline, or held
  unsent by a bundle before the ledger) is refused by the server even once that withdrawal is
  reinstated, as `processing_withdrawn`, and the device drops it. This changes the earlier
  behaviour, where the device grant survived a withdraw and restore (owner confirmation: PR "Needs
  Nick", D2).
- **Claims.** The anonymous journal's rows stay under its uid and are linked to the destination
  (`carried_to`); the destination gets no copy. The anonymous grant still covers only its own
  merged takes (`mergedFrom`), as above. A grant carried to an account that has withdrawn that
  scope, or that withdraws it later, is revoked on the server like its own. Known gap, accepted
  for now: a grant still unacknowledged when the claim deletes the anonymous account is never
  sent, because only the signed-in account's grant is and the anonymous uid is gone
  (`account_claimed`). Its merged takes still upload on it through `mergedFrom`, with no server
  evidence. Closing it means flushing the anonymous outbox before the merge claim is minted, a
  change to `supabase/auth.ts` this amendment leaves alone.
- **Rollback.** An older bundle reads only `at` and `version` and drops `channel` and `recorded`
  when it rewrites; after a roll-forward the grant looks unacknowledged and is resent under the same
  key. No fingerprint input changed.
- **Hash.** `CLOUD_DISCLOSURE_SHA256` (in `consentLedgerState.ts`, not `cloudDisclosure.ts`, whose
  whole source the version test hashes) must equal the sha256 of the hashed disclosure text and
  the registry row in the generated `src/services/consent-disclosures.json`. Since GOO-1003
  (version 2026-10-08) that text is `CLOUD_DISCLOSURE_TEXT` =
  `[CLOUD_DISCLOSURE_TITLE, CLOUD_DISCLOSURE_SUMMARY, CLOUD_DISCLOSURE_FULL].join('\n\n')`, the
  layered screen the person agrees on; through 2026-10-07 it was the single `CLOUD_DISCLOSURE`. Editing the text without
  a version bump now fails `consentLedgerState.test.ts`, and a new version needs a registry row in
  a migration before the bundle that grants it ships, or every grant is refused as
  `unknown_consent_disclosure` (kept and reported, never blocking).

### Worker hosting amendment (GOO-999), 2026-10-07

Since GOO-945 (2026-10-07) the processing worker runs on AWS EC2 in account `063331380238`
(us-east-1), not on Cloud Run. The Cloud Run service is now a temporary request-only webhook
relay. It holds no worker code, database access or credentials. It forwards only the
transcription and RevenueCat webhooks to the AWS worker. So "Google Cloud (our processing
worker)" in the Bedrock correction above is historical: Google Cloud still receives relay
requests and holds Secret Manager, Cloud Logging and Firebase, and Amazon Web Services now hosts
the processing worker as well as Bedrock. This amendment changes no disclosure text or version.
