import { CONSENT_WITHDRAWN_MESSAGE, isProcessingWithdrawnRefusal } from './consentGate';
// base.en (≈148 MB) over small.en (≈488 MB): the large first-run download was the
// single biggest reliability risk — timeouts + OOM on cellular/low-RAM devices and a
// dead-end during App Review (Guideline 2.1). base.en downloads ~3.3x faster/more
// reliably with accuracy that stays strong for English journaling.
export const WHISPER_MODEL_FILENAME = 'ggml-base.en.bin';
// Pin to an immutable commit SHA, NOT `main`. whisper.cpp periodically re-uploads
// its ggml files, which changes their byte size. The download cache is validated
// by exact size (`info.size === WHISPER_MODEL_BYTES`), so when `main` moves the
// on-disk file no longer matches and the model silently re-downloads on every
// launch. Pinning the revision freezes both the URL and the expected bytes.
export const WHISPER_MODEL_REVISION = '5359861c739e955e79d9a303bcbc70fb988958b1';
export const WHISPER_MODEL_URL = `https://huggingface.co/ggerganov/whisper.cpp/resolve/${WHISPER_MODEL_REVISION}/${WHISPER_MODEL_FILENAME}`;
// Exact Content-Length of ggml-base.en.bin at the pinned revision. The download
// cache + post-download integrity check both validate against this exact value.
export const WHISPER_MODEL_BYTES = 147964211;
export const WHISPER_DOWNLOAD_STATE = 'download-state.json';

// --- Whisper model download retry (GOODPARTS-IOS-12) -----------------------
// Hugging Face's CDN intermittently answers the model GET with a transient 5xx /
// gateway timeout (a 504 was the observed first-run failure). A single-attempt
// download then dead-ends the entire onboarding — the exact App Review 2.1 risk.
// A small BOUNDED retry with exponential backoff + full jitter clears the
// overwhelming majority of these without hammering the origin.

/** Total download attempts (initial try + retries) before surfacing an error. */
export const WHISPER_DOWNLOAD_MAX_ATTEMPTS = 4;
/** First-retry backoff; doubles each attempt, capped at the max below. */
export const WHISPER_DOWNLOAD_BACKOFF_BASE_MS = 1000;
/** Ceiling for a single backoff wait so a stuck origin can't wedge onboarding. */
export const WHISPER_DOWNLOAD_BACKOFF_MAX_MS = 15000;

/**
 * Whether an HTTP status from a COMPLETED download is transient and worth
 * retrying. `downloadAsync()` RESOLVES (does not reject) on non-2xx and writes
 * the error-page body to disk, so the caller must inspect the status itself.
 * Retries gateway/server errors (5xx), request timeout (408), too-early (425),
 * rate-limit (429), and range-not-satisfiable (416); everything else
 * (2xx/3xx/other 4xx) is treated as terminal.
 *
 * 416 is included because it is the signature of a resume sent with stale/invalid
 * resumeData: the caller drops resumeData and restarts fresh on any non-2xx, so a
 * 416 is recoverable by a clean re-download rather than a dead-end.
 */
export function isTransientHttpStatus(status: number): boolean {
  if (status === 408 || status === 416 || status === 425 || status === 429) return true;
  return status >= 500 && status <= 599;
}

// Substrings that mark a THROWN download rejection as a transient network fault.
// Matched case-insensitively against the error message. Covers the wrapped
// NSError descriptions RN surfaces on iOS ("Could not connect to the server.",
// "A server with the specified hostname could not be found.", "The network
// connection was lost.") and the java.net forms on Android ("Failed to connect
// to …", "Unable to resolve host …"). The `connect` STEM (not `connection`) is
// deliberate: it also matches "could not connect to" / "cannot connect to host".
const RETRYABLE_DOWNLOAD_ERROR_PATTERNS = [
  'network request failed',
  'connect', // connection / could not connect to / cannot connect to host
  'econnreset',
  'econnrefused',
  'socket',
  'timeout',
  'timed out',
  'gateway',
  'hostname',
  'resolve host', // Android DNS failure ("Unable to resolve host")
  'could not be found', // iOS NSURLErrorCannotFindHost
  'dns',
  'offline', // "The Internet connection appears to be offline."
  // A completed-but-wrong-size body: re-downloading fresh usually clears it.
  'the voice model download was incomplete',
];

/**
 * Decide whether a THROWN download error (a rejected `downloadAsync()`/native
 * fault) is transient and worth retrying. Unknown/fatal errors (e.g. no disk
 * space) return false so the loop surfaces them immediately instead of looping.
 */
export function isRetryableDownloadError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  if (!message) return false;
  // GOO-501: a disk-full write can wrap a message that also matches a broad
  // network pattern (e.g. "download failed: No space left on device" contains
  // "resolve host"-adjacent noise on some OEMs). Storage failures are never
  // transient — retrying cannot free disk space — so they win outright.
  if (isStorageError(error)) return false;
  return RETRYABLE_DOWNLOAD_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

// ---------------------------------------------------------------------------
// GOO-501 — free-space gate for the ~148 MB whisper model download. Without it
// an ENOSPC write failed terminally and the copy blamed Wi-Fi.
// ---------------------------------------------------------------------------

/**
 * Write headroom demanded beyond the model's remaining bytes: temp-file slack,
 * resume bookkeeping, and room so the download doesn't wedge the device at
 * 0 bytes free. With the 148 MB model this puts a fresh download's requirement
 * at ~198 MB — the "about 200 MB" the user-facing copy quotes.
 */
export const WHISPER_DOWNLOAD_HEADROOM_BYTES = 50 * 1024 * 1024;

/**
 * Whether the device has room to download the rest of the model. Resuming a
 * partial file only needs the REMAINING bytes plus headroom — demanding the
 * full budget again would wrongly block the resume that finishes the last few
 * MB. `freeBytes: null` means the free-space probe itself failed; fail OPEN so
 * a probe error never blocks a download the disk could actually hold (a real
 * shortage still surfaces as ENOSPC from the write, classified below).
 */
export function hasEnoughDiskForModelDownload(
  freeBytes: number | null,
  alreadyDownloadedBytes: number
): boolean {
  if (freeBytes == null) return true;
  const remaining = Math.max(WHISPER_MODEL_BYTES - alreadyDownloadedBytes, 0);
  return freeBytes >= remaining + WHISPER_DOWNLOAD_HEADROOM_BYTES;
}

// Platform disk-full signatures: POSIX ENOSPC (errno 28) as Android/Linux and
// iOS surface it, iOS's NSFileWriteOutOfSpaceError, and the plainer phrasings
// OEM download stacks wrap around them.
const STORAGE_ERROR_PATTERNS = [
  'enospc',
  'no space left',
  'out of space',
  'not enough space',
  // Also matches MODEL_STORAGE_MESSAGE itself, so the stable copy re-entering
  // the classifier (a wrapped rethrow) still reads as a storage failure.
  'not enough free space',
  'disk full',
  'storage full',
  'nsfilewriteoutofspaceerror',
];

/** Whether a thrown download/write error is a disk-space failure. */
export function isStorageError(error: unknown): boolean {
  const message = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
  if (!message) return false;
  return STORAGE_ERROR_PATTERNS.some((pattern) => message.includes(pattern));
}

/**
 * The stable user-facing storage message. recording.ts throws it (pre-check and
 * ENOSPC classification) and recordModelStatus passes it through verbatim so the
 * failure card blames storage instead of Wi-Fi.
 */
export const MODEL_STORAGE_MESSAGE =
  'Not enough free space for the voice model. Free up about 200 MB and tap the mic to retry.';

// ---------------------------------------------------------------------------
// GOO-500 — Android audio focus during capture. The AudioFocus local module
// emits these change types; this decides what the running take does about them.
// ---------------------------------------------------------------------------

/** Focus change types emitted by modules/audio-focus (Android only). */
export type AudioFocusChangeType =
  | 'loss'
  | 'transient-loss'
  | 'transient-loss-duck'
  | 'gain'
  | 'silenced';

/**
 * What a running take should do on an audio-focus change. A phone call DURING a
 * take surfaces as transient loss and a media app grabbing full focus as loss —
 * both silence the mic at the HAL, so keeping the take running would only
 * produce a silent WAV with no explanation. 'silenced' is the recording-config
 * callback reporting our capture client silenced (API 29+): it covers the
 * call-BEFORE-take ordering, where the focus request is denied outright and no
 * loss event can ever fire. Ducking affects playback volume, not capture, and
 * gain means focus came back; neither ends the take.
 */
export function audioFocusStopAction(type: string): 'stop' | 'none' {
  return type === 'loss' || type === 'transient-loss' || type === 'silenced' ? 'stop' : 'none';
}

/**
 * Why a stop-worthy focus change ended a take. Android 10+ silences the mic of an app the user
 * left, so a 'silenced' while a departure is marked is the user leaving. A call or another
 * app's focus loss stays an interruption, departed or not (GOO-742).
 */
export function focusStopReason(type: string, departed: boolean): 'backgrounded' | 'interrupted' {
  return type === 'silenced' && departed ? 'backgrounded' : 'interrupted';
}

/**
 * Keep only a genuine partial download for a range resume. Empty or oversized
 * files cannot be continued safely and must restart from zero.
 */
export function shouldResumeIncompleteDownload(
  downloadedBytes: number,
  expectedBytes: number,
): boolean {
  return downloadedBytes > 0 && downloadedBytes < expectedBytes;
}

/**
 * The first four bytes of a ggml model, base64-encoded: `6c 6d 67 67` ("lmgg", the ggml magic
 * stored little-endian). Verified against the pinned revision itself with a ranged request
 * rather than taken from documentation.
 */
export const WHISPER_MODEL_MAGIC_BASE64 = 'bG1nZw==';

/**
 * Whether a retained prefix is plausibly the model rather than something else left at that path.
 *
 * Length alone cannot tell them apart. The OLD downloader wrote whatever the response body
 * contained, so a process that died before its status check could leave an HTML or JSON error
 * page at this URI — non-empty and far under the expected size, which reads as a perfectly good
 * resume prefix. The range downloader would then request the next range from that body's length
 * and append real model bytes after it, reaching EXACTLY the expected size with a corrupt file.
 * The final size check passes, `isWhisperModelDownloaded` reports ready, and the failure surfaces
 * much later as an unexplained native init error.
 *
 * Checking the magic closes that without discarding what the resume is for: a genuine partial
 * download — including an orphan prefix from the old Android downloader — starts with these bytes,
 * and an error page does not.
 *
 * Deliberately NOT a whole-file checksum. The digest of a partial file is unknown by definition,
 * so it could only validate the completed model, which is exactly when it is too late to avoid
 * having downloaded 148 MB onto a bad prefix.
 */
export function looksLikeModelPrefix(firstBytesBase64: string | null): boolean {
  return firstBytesBase64 === WHISPER_MODEL_MAGIC_BASE64;
}

/**
 * Exponential backoff (ms) with FULL jitter for the just-failed 1-indexed
 * attempt. Full jitter (a random point in [0, capped]) de-synchronizes a fleet
 * of first-run installs all recovering from the same HF outage, avoiding a
 * thundering-herd retry spike against the origin.
 */
export function whisperDownloadBackoffMs(
  attempt: number,
  random: () => number = Math.random,
  base: number = WHISPER_DOWNLOAD_BACKOFF_BASE_MS,
  max: number = WHISPER_DOWNLOAD_BACKOFF_MAX_MS,
): number {
  const exponential = base * 2 ** (attempt - 1);
  const capped = Math.min(exponential, max);
  return Math.floor(clampFraction(random()) * capped);
}

/** Hard upper bound for a single recording. Whisper memory + transcription
 * latency degrade past this point, and journal entries longer than this are
 * almost always an unattended-recorder scenario. */
export const RECORDING_MAX_DURATION_SEC = 30 * 60;

/** When to surface a soft warning to the user so they can wrap up before
 * the hard cap auto-stops them. */
export const RECORDING_WARN_THRESHOLD_SEC = 25 * 60;

/** Clamp a fraction to [0,1]. */
export function clampFraction(fraction: number): number {
  return Math.min(Math.max(fraction, 0), 1);
}

export type RecordingDurationState = 'ok' | 'warning' | 'capped';

/**
 * Classify a recording's running duration so the UI and timer can decide
 * whether to keep going, warn, or hard-stop. Pure — no native deps.
 */
export function classifyRecordingDuration(
  durationSec: number,
  warnAt: number = RECORDING_WARN_THRESHOLD_SEC,
  capAt: number = RECORDING_MAX_DURATION_SEC
): RecordingDurationState {
  if (durationSec >= capAt) return 'capped';
  if (durationSec >= warnAt) return 'warning';
  return 'ok';
}

/**
 * Seconds remaining until the hard cap kicks in. Floors at 0 so the UI
 * never shows a negative remaining-time.
 */
export function secondsUntilCap(
  durationSec: number,
  capAt: number = RECORDING_MAX_DURATION_SEC
): number {
  return Math.max(0, capAt - durationSec);
}

/** Mic capture format: 16 kHz, 16-bit, mono — what the WAV is built at and what
 *  whisper expects. One sample is two bytes, so bytes ÷ 32 000 = seconds. */
export const PCM_SAMPLE_RATE = 16000;
const PCM_BYTES_PER_SECOND = PCM_SAMPLE_RATE * 2;

/** Milliseconds of audio one PCM buffer of `bufferBytes` holds at the capture format. */
export function pcmBufferDurationMs(bufferBytes: number): number {
  return (bufferBytes / PCM_BYTES_PER_SECOND) * 1000;
}

/** The buffer size that has shipped on iOS (512 ms) — unchanged by GOO-483. */
export const DEFAULT_PCM_BUFFER_BYTES = 16 * 1024;

/**
 * Android buffer size (64 ms). @fugood/react-native-audio-pcm-stream's Android module
 * (RNLiveAudioStreamModule.java) discards the first TWO buffers after start() "to
 * eliminate click sound" and its stop() is a void flag-set, so the read in flight when
 * JS stops is emitted after stop() has resolved. With the iOS-sized 16 KiB buffer that
 * was 1.0 s of head loss and up to 0.5 s of tail clip on every take; at 2 KiB it is
 * ~0.13 s and ~0.06 s (GOO-483). The module clamps to AudioRecord.getMinBufferSize,
 * so a device with a larger minimum still gets its minimum.
 */
export const ANDROID_PCM_BUFFER_BYTES = 2048;

/**
 * How long JS keeps listening after the native stop() resolves on Android, so the
 * in-flight buffer is kept rather than emitted to no listener — and so the recording
 * thread's `recorder.release(); recorder = null` has run before a new take can
 * init() a fresh AudioRecord into the same field (the stop→start race).
 */
export const ANDROID_PCM_STOP_DRAIN_MS = 300;

export interface PcmCaptureTuning {
  bufferSize: number;
  stopDrainMs: number;
}

/** Per-OS capture tuning. Pure: the caller passes `Platform.OS`. */
export function pcmCaptureTuning(os: string): PcmCaptureTuning {
  if (os === 'android') {
    return { bufferSize: ANDROID_PCM_BUFFER_BYTES, stopDrainMs: ANDROID_PCM_STOP_DRAIN_MS };
  }
  return { bufferSize: DEFAULT_PCM_BUFFER_BYTES, stopDrainMs: 0 };
}

/**
 * Shown when the native mic stream cannot be initialised (mic held exclusively by
 * another app, HAL refusal, unsupported config). Before GOO-483 the Android init()
 * rejection was unawaited, so the UI ran a timer for the whole take and then said
 * "Didn't catch any speech".
 */
export const PCM_INIT_FAILED_MESSAGE =
  'Could not start recording. The microphone is unavailable right now. Please try again.';

export type AppStateLike = 'active' | 'background' | 'inactive' | string;

/**
 * Decide whether an AppState transition should auto-stop an in-flight
 * recording. Backgrounding while recording almost always means the user
 * forgot — flush the buffer and transcribe what we have rather than
 * losing the entry entirely.
 *
 * Gates on `next` (not `prev`) — `AppState.currentState` can be `'unknown'`
 * on Android during cold start, and requiring `prev === 'active'` would
 * skip the very first background transition and silently lose the
 * recording. The `isRecording` guard alone is enough to prevent stray
 * fires while idle; the `prev !== next` check suppresses no-op repeats.
 */
export function shouldStopRecordingOnAppState(
  prev: AppStateLike,
  next: AppStateLike,
  isRecording: boolean
): boolean {
  if (!isRecording) return false;
  if (next === prev) return false;
  return next === 'background' || next === 'inactive';
}

/**
 * How long Android's 'background' must persist before a take is ended.
 *
 * RN Android emits 'background' from `onHostPause`, which fires for ANY Activity
 * pause — a runtime-permission dialog, the Google Sign-In account picker, the Play
 * Billing purchase sheet, the share sheet — and Android never emits 'inactive'. A
 * paused-but-visible app is still capturing, so stopping on the first 'background'
 * ended takes that were never left (the Play pre-launch crawler hit this three
 * times at 17–20 s; GOO-482).
 *
 * 10 s is long enough to answer a dialog (the owner's call, GOO-742). A dialog left up
 * longer ends the take like leaving does: AppState cannot tell the two apart. A real
 * departure may end sooner on Android 10+, where the platform silences the mic of an app
 * the user can no longer see and the 'silenced' focus event stops the take (per the
 * platform docs; not yet confirmed on a device). The same `onHostPause` also pauses JS
 * timers (RN 0.86 source), so this window is measured on the PCM stream's clock, not by
 * a timer (see {@link liveTakeDeadline}).
 */
export const ANDROID_AUTO_STOP_GRACE_MS = 10_000;

/**
 * Grace window for the auto-stop on a given OS. Only Android gets one: iOS
 * distinguishes 'inactive' (control centre, incoming call) from 'background' and
 * both already meant "stop now" under Decision 013 — unchanged here. Pure: the
 * caller passes `Platform.OS`.
 */
export function appStateAutoStopGraceMs(os: string): number {
  return os === 'android' ? ANDROID_AUTO_STOP_GRACE_MS : 0;
}

export type AutoStopAction = 'none' | 'stop' | 'arm' | 'cancel';

/**
 * What the AppState listener should do on a transition, given whether a deferred
 * stop is already armed, how long the grace window is, and how long the app has been
 * away since that stop was armed.
 *
 * - `stop`   — end the take now: no grace window, or the app is back only after the
 *              whole window passed. Android pauses JS timers while the app is away, so
 *              the armed timer never fired and the return is the first chance to act.
 * - `arm`    — mark the departure; the take ends if the app stays away for the window.
 * - `cancel` — the app came back inside the window: forget the departure.
 * - `none`   — nothing to do (not recording, no-op repeat, or a departure is already armed).
 *
 * Kept pure so the debounce is covered by tests rather than only by a device.
 */
export function appStateAutoStopAction(
  prev: AppStateLike,
  next: AppStateLike,
  isRecording: boolean,
  hasPendingStop: boolean,
  graceMs: number,
  awayMs: number,
): AutoStopAction {
  if (hasPendingStop && next === 'active') return awayMs >= graceMs ? 'stop' : 'cancel';
  if (!shouldStopRecordingOnAppState(prev, next, isRecording)) return 'none';
  if (graceMs <= 0) return 'stop';
  return hasPendingStop ? 'none' : 'arm';
}

/**
 * The app state a starting take's commit compares the current one with. Record is tapped in
 * the app, so it is the state at the tap: an app that left while the start was preparing or
 * opening the mic has left, even though no take listener was installed to hear it (GOO-747).
 * The one exception is an app still 'inactive' once the start has prepared, which is iOS
 * coming back from the microphone permission prompt the start itself raised (the prompt is
 * never 'background'). It is compared from there, so its return is not taken for a departure.
 */
export function startAppStateBaseline<T extends AppStateLike>(atTap: T, afterPrepare: T): T {
  return afterPrepare === 'inactive' ? afterPrepare : atTap;
}

/** Whole seconds between two wall-clock times; 0 if the clock was set backwards. */
export function elapsedSeconds(fromMs: number, toMs: number): number {
  return Math.max(0, Math.floor((toMs - fromMs) / 1000));
}

export type LiveTakeDeadline = 'none' | 'departed' | 'capped';

/**
 * Whether a live take has outlasted its departure grace or its duration cap, by the wall
 * clock. Checked on every PCM chunk: when Android pauses JS timers (the app is away, or an
 * Eyes-closed take's screen is off), the stream keeps delivering, so it is the clock that
 * still runs and the grace and the cap stay enforced (GOO-742). Whichever deadline falls first
 * is the reason; a take ended either way is still cut where the app was left, if it was.
 */
export function liveTakeDeadline(
  nowMs: number,
  startedAtMs: number,
  departedAtMs: number | null,
  graceMs: number,
): LiveTakeDeadline {
  const capDue = startedAtMs + RECORDING_MAX_DURATION_SEC * 1000;
  // A clock set backwards only delays this; it never counts as time away.
  const departureDue = departedAtMs === null ? Infinity : departedAtMs + graceMs;
  if (nowMs < Math.min(capDue, departureDue)) return 'none';
  return departureDue <= capDue ? 'departed' : 'capped';
}

/**
 * Narrow an unknown caught value to a user-facing string. Falls back to
 * `fallback` when the value can't be coerced to a meaningful message.
 *
 * Server REFUSALS are translated before the raw message is used (GOO-684). This function
 * otherwise passes `error.message` through verbatim, which is right for copy the server wrote
 * for a person but wrong for a policy code: a withdrawn account would be shown the bare token
 * `processing_withdrawn [code=P0001]`. Handled here rather than at each call site because this
 * is the one place every caught recording error is turned into words.
 */
export function normalizeRecordingError(error: unknown, fallback: string): string {
  if (isProcessingWithdrawnRefusal(error)) return CONSENT_WITHDRAWN_MESSAGE;
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error.length > 0) return error;
  return fallback;
}

export interface WhisperTranscriptionResult {
  result?: string;
  text?: string;
}

/**
 * Strip whisper.cpp's non-speech annotations. It emits bracketed/parenthesized
 * markers for non-speech audio — e.g. "[BLANK_AUDIO]", "[ Silence ]", "(music)"
 * — which should never become journal content. A transcript that is ONLY such
 * markers means nothing was said, so it collapses to an empty string.
 */
export function stripNonSpeechMarkers(text: string): string {
  return text
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pull the transcription string out of whisper.rn's result shape, which
 * has historically used both `result` and `text` keys depending on the
 * underlying ggml build. Returns the first candidate that has real speech
 * after non-speech markers are stripped — `??` would treat an empty-string
 * `result` as present and drop a valid `text` fallback, and a "[BLANK_AUDIO]"
 * candidate would otherwise be saved as an entry.
 */
export function extractTranscription(
  result: WhisperTranscriptionResult | null | undefined
): string {
  if (!result) return '';
  const candidates = [result.result, result.text];
  for (const c of candidates) {
    if (typeof c === 'string') {
      const cleaned = stripNonSpeechMarkers(c);
      if (cleaned) return cleaned;
    }
  }
  return '';
}
