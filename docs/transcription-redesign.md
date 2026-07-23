# Transcription Redesign (v1.1) — Cloud default + on-device privacy opt-out

Status: **Design / not started.** Does **not** block the build-74 App Store resubmission
(current on-device Whisper flow already clears rejection 2.1(a)). This is the next
iteration.

## 1. Goal

Eliminate the first-run friction/confusion of the ~148 MB Whisper download by making a
**zero-download cloud transcription path the default**, while offering an **on-device
opt-out framed as a privacy choice** ("Private mode — transcribe fully on your device")
that downloads a model with clear progress UI.

## 2. Decision (with the correction from verification)

- **Default = cloud transcription.** NOT Apple server-side — Apple's speech APIs cap at
  ~1 minute (see §3), and journal takes run to 30 minutes. Cloud default = **third-party
  STT called via our own backend proxy** (a new Supabase Edge Function — see §5).
- **Provider = AssemblyAI Universal-2 (primary), Deepgram Nova-3 (fallback).** _Updated
  2026-07-23 from the original Deepgram-only pick after a current-state re-check (see §3a)._
  AssemblyAI now undercuts Deepgram on price ($0.15/hr = $0.0025/min vs $0.0043/min),
  tops 2026 accuracy leaderboards, and — decisive for a small team — offers a **self-serve
  HIPAA BAA** signable in minutes with no sales call and no premium pricing (Deepgram's BAA
  runs through enterprise sales). Both offer EU residency + zero/configurable retention and
  swallow a 30-min single request. Keep the proxy provider-swappable: Deepgram Nova-3 is an
  equally-safe fallback, Groq whisper-large-v3-turbo ($0.04/hr) is the cheap engine for a
  future free tier. **Do NOT default to OpenAI gpt-4o-transcribe** — it hard-caps a request
  at 25 min / 25 MB, which breaks a 30-min entry.
- **Opt-out = on-device**, user-selectable, framed as maximum privacy — and a genuine
  differentiator (the reference app Voicenotes has no on-device mode at all; see §3b):
  - iOS 18–25 + Android: **whisper.rn** (current engine; downloaded on opt-in only).
  - iOS 26+: **SpeechAnalyzer** (custom native module; OS-managed model download) — a
    later optimization; fall back to whisper.rn until built. _(iOS-26 RN-library status
    not re-verified this session; treat as unchanged from the original finding in §3.)_
- Selection happens in an **onboarding step** and is changeable in **Settings**.

## 3. Verified constraints (what shaped the decision)

| Fact | Consequence | Source |
|---|---|---|
| `SFSpeechRecognizer` server recognition ~1-min cap (still current) | Apple cloud can't do 30-min journals | Apple Dev Forums #82839; SFSpeechURLRecognitionRequest docs |
| `SFSpeechURLRecognitionRequest` transcribes only ~first minute (on/off device) | Apple on-device file path also unusable for long audio | SitePoint iOS Speech; Gubarenko iOS 26 guide |
| iOS 26 `SpeechAnalyzer`/`SpeechTranscriber`: on-device, long-form, OS-managed model download, faster than Whisper | Ideal on-device path — but **iOS 26+ only** | Apple "Bringing advanced speech-to-text"; WWDC25 s.277 |
| No production RN library for long-form on-device SpeechAnalyzer (`expo-speech-recognition` = 1-min cap, no Analyzer; `expo-speech-transcriber` = <1-min PoC) | iOS 26 on-device = custom native module work | npm/GitHub; Callstack blog |
| Deepgram Nova-3: 30-min single request, ~$0.0043/min, zero-retention default, EU endpoint, HIPAA BAA | Best cloud default | futureagi 2026; Deepgram pricing/privacy docs |
| Cloud path needs only `NSMicrophoneUsageDescription`; `NSSpeechRecognitionUsageDescription` only if using Apple's Speech framework | Simpler entitlements for cloud | Apple app-privacy |
| Sending audio off-device = new "Audio Data" collection disclosure + consent for mental-health audio | Privacy label + consent gate + policy update required | Apple app-privacy / user-privacy |

## 3a. Provider re-check (2026-07-23)

Current-state research on the 30-min / single-request / English / privacy-first profile:

| Provider | Batch price | Max request | Retention | HIPAA BAA | EU | Verdict |
|---|---|---|---|---|---|---|
| **AssemblyAI Universal-2** | **$0.15/hr** ($0.0025/min) | 5 GB / 10 h | configurable / zero | **self-serve, minutes, no premium** | yes (`api.eu.assemblyai.com`) | **New default** |
| Deepgram Nova-3 | $0.0043/min | long-form | **zero by default** | via enterprise sales | mature | **Fallback (safe)** |
| ElevenLabs Scribe v2 | $0.22/hr | 5 GB / 10 h | ZDR mode | enterprise sales | — | accuracy leader, only if needed |
| Groq whisper-large-v3-turbo | $0.04/hr | 100 MB (URL, paid) | ZDR | addendum | weak | cheap free-tier engine |
| Mistral Voxtral Transcribe 2 | $0.003/min | — | ZDR (Scale) | **none (self-host only)** | EU-native | pick if GDPR-not-HIPAA |
| OpenAI gpt-4o-transcribe | $0.006/min | **25 min / 25 MB cap** | enterprise-gated | — | — | **disqualified as default** |

**Pivotal precondition (resolves the PHI open decision's direction):** a direct-to-consumer
mental-health journaling app is usually **not** a HIPAA covered entity or business associate
(it handles no PHI on behalf of a provider/health plan), so a signed BAA may be **legally
optional** — in which case zero-retention + EU + a strong DPA + clear consent is sufficient,
and Voxtral (EU/accuracy) or Groq (cost) become viable. Get legal sign-off on the
classification; until then, prefer a provider that offers a BAA cheaply (AssemblyAI) so the
decision is reversible either way.

## 3b. Voicenotes reference (the product this iteration is modeled on)

Voicenotes is **cloud-only, no on-device option** — which validates making cloud the default.
Patterns to copy, and one to diverge on:

- **Copy — auto-segmentation of long recordings.** On hitting its cap Voicenotes silently
  starts a new linked "subnote" (no user action). GoodParts' ~30-min entries should chunk
  long audio into linked segments automatically, in BOTH the cloud and on-device paths.
- **Copy — value-first onboarding.** Value screens → just-in-time mic permission at the
  first record → red record button + live waveform. Never put a model download or a hard
  paywall between the user and their first entry.
- **Copy — explicit no-training promise.** "We never use your recordings, transcripts, or
  content to train any AI model — including our providers." Place it near the cloud toggle.
- **Diverge — go further on retention.** Voicenotes stores audio on US AWS **indefinitely**
  until manual deletion. GoodParts should **discard audio immediately after transcription**
  (upload → transcribe → discard; nothing at rest) and lead with the on-device "private
  mode" as a differentiator Voicenotes does not offer — not bury privacy in the policy.

## 4. Architecture

A single port with swappable implementations, selected by user choice + `Platform.Version`.

```
// As implemented in src/services/transcription/types.ts (Phase 1).
interface Transcriber {
  readonly id: 'whisperOnDevice' | 'cloudAssemblyAI' | 'speechAnalyzerOnDevice';
  isReady(): Promise<boolean>;
  prepare(onProgress?: (fraction: number) => void): Promise<void>; // no-op for cloud
  transcribe(wavUri: string, opts: { language: string }): Promise<string>;
  release(): void; // whisper: free the native context; cloud: no-op
}
```

- `recording.ts` already isolates transcription (single-flight queue, WAV-on-stop).
  Refactor `ensureContext`/`transcribeWav` to delegate to the selected `Transcriber`.
- The current whisper-specific download/init logic becomes the `whisperOnDevice`
  implementation; `recordModelStatus` state machine (from PR #163) drives its download UI.
- `cloudAssemblyAI.transcribe` uploads the WAV to our backend proxy → AssemblyAI (Deepgram
  as the swappable fallback; see §2/§3a) → returns text.

### Per-iOS behavior

| iOS | Cloud default | On-device opt-out |
|---|---|---|
| 18–25 | Deepgram (proxy) | whisper.rn (downloaded) |
| 26+ | Deepgram (proxy) | SpeechAnalyzer (custom native, OS-downloaded) — fall back to whisper.rn until built |

**Do not use** `SFSpeechRecognizer` / `expo-speech-recognition` in either path (1-min cap).

## 5. Backend proxy (cloud path) — lives in `../feeling-mindful-supabase`

Confirmed by scanning the repo: it currently has one Edge Function (`suggest-part-names`), a
Cloud Run `worker/` (pipeline: cleanup → analyze → detect-persons → embed …), and
`submit_entry(text)` — i.e. **transcription already happens pre-submit; the pipeline starts
from TEXT.** So the cloud path is a thin, isolated addition:

- **New Supabase Edge Function `transcribe`** (sibling of `suggest-part-names`). It holds the
  provider API key (Supabase secret), calls AssemblyAI Universal-2 (EU endpoint,
  zero/short retention), and returns transcript text. **Never ship the provider key in the app.**
- **Ephemeral audio — nothing at rest.** App uploads the WAV → Edge Function transcribes →
  **discards immediately**. No audio persisted in Supabase Storage; provider configured
  zero-retention. This is the whole privacy pitch and it beats the Voicenotes reference.
- **No worker / pipeline change.** The app still calls the existing `submit_entry(text)` with
  the returned transcript, exactly as the on-device path does today. The pipeline never sees
  audio. `submit_entry` stays text-in.
- Reuse the existing Supabase anonymous auth to authorize the `transcribe` call; **rate-limit
  per uid** (a 30-min upload is a real cost/abuse surface). Keep the provider swappable behind
  this one function so switching AssemblyAI ↔ Deepgram ↔ Groq is a server-only change.
- For 30-min entries, segment long audio into chunks server-side (mirrors the Voicenotes
  subnote pattern) and concatenate the transcripts before returning.

## 6. Onboarding & settings UX

- **New onboarding step ("How your words are transcribed"):**
  - Default selected: **"Cloud (recommended)"** — instant, no download; one line that audio
    is securely processed off-device and not retained.
  - Alternative: **"Private / on-device"** — transcription never leaves the device;
    downloads a ~148 MB model (shows the download UI from the §7 redesign).
- **Settings toggle** to switch later; switching to on-device triggers the download flow.
- Keep onboarding **completion non-blocking** (the 2.1 fix) regardless of choice.

## 7. On-device download UI (folds in the earlier "too subtle" fix)

Split prep phases so the big first-run download is prominent but the fast per-launch init
stays silent (avoids the Sentry cold-launch leak):

| Phase | Record card | Blocks app? |
|---|---|---|
| `downloading` (first run) | Prominent progress on the record card ("Setting up on-device voice · 42%", one-time ~148 MB) | No |
| `checking`/`initializing` | Normal card (silent, sub-second) | No |
| `error` | Retry on card ("Couldn't finish setup — tap to retry, Wi-Fi recommended") | No |
| `ready` | Normal | — |

Only reached when the user picks the on-device opt-out.

## 8. Privacy / compliance changes (REQUIRED before cloud ships)

- **App Privacy label is already filed as "Audio Data NOT collected — on-device Whisper"**
  (App Store Connect questionnaire, completed manually). Shipping cloud default makes that
  label FALSE — it must be re-filed to declare **Audio Data** collection + the third-party
  processor BEFORE the cloud path is enabled in a public build. This is a hard gate, not code.
- Rewrite mic/onboarding copy: current "your voice stays on-device and is never stored in
  the cloud as audio" is **false under cloud default** — reframe around the on-device
  *option*, and add the explicit no-training promise (§3b).
- App Privacy nutrition label: declare **Audio Data** collection (+ linkage) for the cloud
  path; disclose the third-party processor.
- In-app **consent gate** before first cloud upload; update privacy policy.
- Execute a **BAA** with the cloud provider before enabling cloud upload if journal audio
  is PHI-adjacent (get legal sign-off on classification).
- `PrivacyInfo.xcprivacy`: keep provider SDKs out of the app (backend proxy) to minimize
  manifest obligations.

## 9. Phased rollout

> **Phase 1 status (2026-07-23): DONE** — `Transcriber` port shipped on branch
> `feat/transcriber-port-phase1` (`src/services/transcription/{types,transcriberConfig,registry}.ts`
> + whisper adapter in `recording.ts`), behavior-preserving, 791 tests, reviewed MERGE.
> **Phase 2 MUST close this gap the final review flagged:** the port is only wired at the
> three public entry points (`prefetchWhisperModel`→`prepare`, drain→`transcribe`,
> `releaseWhisper`→`release`). `startRecording`'s record-time warm (`recording.ts:~1410`) and
> the drain-loop pre-flight readiness gate still call whisper's `ensureContext()` directly and
> read the whisper `context` singleton directly. Harmless while whisper is the only engine, but
> once `cloudAssemblyAI` can be active this would still download the 148 MB whisper model at
> record time — Phase 2 must route record-time readiness through `getActiveTranscriber()` and
> stop reaching the whisper singleton directly.

1. **Provider abstraction** behind current whisper.rn (no behavior change) + tests. **[DONE]**
2. **AssemblyAI backend proxy** (Supabase `transcribe` Edge Function) + `cloudAssemblyAI` impl (behind a flag).
3. **Onboarding selection step + Settings toggle**; default = cloud (flagged rollout).
4. **Privacy copy / labels / consent / policy / BAA.**
5. **On-device download UI redesign** (§7).
6. (Later) **iOS 26 SpeechAnalyzer** custom native module for the on-device path.

## 10. Open decisions — resolved 2026-07-23 (was open in the original draft)

- ~~Cloud provider: Deepgram vs AssemblyAI?~~ **RESOLVED → AssemblyAI Universal-2 default,
  Deepgram Nova-3 fallback** (§3a). AssemblyAI is now cheaper AND has the self-serve BAA; the
  original "AssemblyAI is ~2–3x cost" assumption was stale. Keep the proxy swappable.
- ~~Is journal audio PHI?~~ **LIKELY NOT** a HIPAA covered-entity/BA obligation for a D2C
  journaling app → a BAA is probably legally optional (§3a). **Still requires legal sign-off**
  before relying on it; choosing AssemblyAI keeps a cheap BAA available either way.
- Consent UX: **recommend a hard consent gate on the FIRST cloud upload** (just-in-time, like
  Voicenotes' just-in-time mic permission) rather than a wall of consent at onboarding — the
  onboarding step selects the mode; the gate confirms it at the moment audio first leaves the
  device. (Still a product call.)
- Default for iOS 26 devices: **cloud, for consistency** — auto-preferring SpeechAnalyzer is a
  later optimization once the native module exists (§4), not a launch requirement.

### Remaining genuinely-open (need you / legal, not research)
- Legal classification of journal audio (gates whether a BAA is mandatory).
- Whether to offer a cheap **free-tier** transcription engine (Groq) vs paywalling cloud.
- Retention posture wording for the privacy policy + consent copy.

## 11. Sources

Apple Dev Forums #82839; SFSpeechRecognizer / SFSpeechURLRecognitionRequest docs; Apple
"Bringing advanced speech-to-text capabilities to your app" (WWDC25 s.277); Gubarenko iOS 26
SpeechAnalyzer guide; GIGAZINE SpeechAnalyzer benchmark; npm `expo-speech-recognition`;
GitHub `DaveyEke/expo-speech-transcriber`; Callstack on-device SpeechAnalyzer blog; futureagi
2026 STT guide; Deepgram pricing + data-privacy docs; AssemblyAI ZDR FAQ; Apple app-privacy /
user-privacy-and-data-use.
