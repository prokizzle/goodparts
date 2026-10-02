import {
  PCM_SAMPLE_RATE,
  ANDROID_PCM_BUFFER_BYTES,
  ANDROID_PCM_STOP_DRAIN_MS,
  DEFAULT_PCM_BUFFER_BYTES,
  PCM_INIT_FAILED_MESSAGE,
  pcmBufferDurationMs,
  pcmCaptureTuning,
  normalizeRecordingError,
  extractTranscription,
  stripNonSpeechMarkers,
} from '../recordingUtils';
import {
  WHISPER_MODEL_FILENAME,
  WHISPER_MODEL_URL,
  WHISPER_MODEL_BYTES,
  WHISPER_DOWNLOAD_STATE,
  WHISPER_DOWNLOAD_MAX_ATTEMPTS,
  WHISPER_DOWNLOAD_BACKOFF_BASE_MS,
  WHISPER_DOWNLOAD_BACKOFF_MAX_MS,
  clampFraction,
  isTransientHttpStatus,
  isRetryableDownloadError,
  hasEnoughDiskForModelDownload,
  isStorageError,
  MODEL_STORAGE_MESSAGE,
  WHISPER_DOWNLOAD_HEADROOM_BYTES,
  shouldResumeIncompleteDownload,
  whisperDownloadBackoffMs,
} from '../whisperDownloadPolicy';
import {
  ANDROID_AUTO_STOP_GRACE_MS,
  RECORDING_MAX_DURATION_SEC,
  RECORDING_WARN_THRESHOLD_SEC,
  appStateAutoStopAction,
  appStateAutoStopGraceMs,
  audioFocusStopAction,
  classifyRecordingDuration,
  elapsedSeconds,
  focusStopReason,
  liveTakeDeadline,
  secondsUntilCap,
  shouldStopRecordingOnAppState,
  startAppStateBaseline,
} from '../recordingTakeLifecycle';

describe('WHISPER_MODEL_FILENAME', () => {
  it('is the base English Whisper model', () => {
    expect(WHISPER_MODEL_FILENAME).toBe('ggml-base.en.bin');
  });
});

describe('WHISPER_MODEL_URL', () => {
  it('points to the Hugging Face whisper.cpp release', () => {
    expect(WHISPER_MODEL_URL).toContain('huggingface.co/ggerganov/whisper.cpp');
    expect(WHISPER_MODEL_URL).toContain(WHISPER_MODEL_FILENAME);
  });

  it('pins an immutable commit revision, not the moving main ref', () => {
    // A `resolve/main` URL lets upstream re-uploads change the file size and
    // break the exact-size cache check (model re-downloads every launch).
    expect(WHISPER_MODEL_URL).not.toContain('/resolve/main/');
    expect(WHISPER_MODEL_URL).toMatch(/\/resolve\/[0-9a-f]{40}\//);
  });
});

describe('WHISPER_MODEL_BYTES', () => {
  it('is the known size of ggml-base.en.bin at the pinned revision', () => {
    expect(WHISPER_MODEL_BYTES).toBe(147964211);
  });
});

describe('WHISPER_DOWNLOAD_STATE', () => {
  it('names the download state file', () => {
    expect(WHISPER_DOWNLOAD_STATE).toBe('download-state.json');
  });
});

describe('RECORDING_MAX_DURATION_SEC', () => {
  it('caps recordings at 30 minutes', () => {
    expect(RECORDING_MAX_DURATION_SEC).toBe(30 * 60);
  });
});

describe('RECORDING_WARN_THRESHOLD_SEC', () => {
  it('warns 5 minutes before the cap', () => {
    expect(RECORDING_WARN_THRESHOLD_SEC).toBe(25 * 60);
    expect(RECORDING_MAX_DURATION_SEC - RECORDING_WARN_THRESHOLD_SEC).toBe(5 * 60);
  });
});

describe('clampFraction', () => {
  it('returns the value unchanged when in range', () => {
    expect(clampFraction(0)).toBe(0);
    expect(clampFraction(0.5)).toBe(0.5);
    expect(clampFraction(1)).toBe(1);
  });

  it('clamps values below 0 to 0', () => {
    expect(clampFraction(-0.1)).toBe(0);
    expect(clampFraction(-1)).toBe(0);
  });

  it('clamps values above 1 to 1', () => {
    expect(clampFraction(1.1)).toBe(1);
    expect(clampFraction(2)).toBe(1);
  });
});

describe('classifyRecordingDuration', () => {
  it('returns "ok" before the warn threshold', () => {
    expect(classifyRecordingDuration(0)).toBe('ok');
    expect(classifyRecordingDuration(60)).toBe('ok');
    expect(classifyRecordingDuration(RECORDING_WARN_THRESHOLD_SEC - 1)).toBe('ok');
  });

  it('returns "warning" between warn threshold and cap', () => {
    expect(classifyRecordingDuration(RECORDING_WARN_THRESHOLD_SEC)).toBe('warning');
    expect(classifyRecordingDuration(RECORDING_MAX_DURATION_SEC - 1)).toBe('warning');
  });

  it('returns "capped" at or beyond the hard cap', () => {
    expect(classifyRecordingDuration(RECORDING_MAX_DURATION_SEC)).toBe('capped');
    expect(classifyRecordingDuration(RECORDING_MAX_DURATION_SEC + 30)).toBe('capped');
  });

  it('respects custom thresholds', () => {
    expect(classifyRecordingDuration(10, 5, 20)).toBe('warning');
    expect(classifyRecordingDuration(25, 5, 20)).toBe('capped');
    expect(classifyRecordingDuration(2, 5, 20)).toBe('ok');
  });
});

describe('secondsUntilCap', () => {
  it('returns remaining seconds until the cap', () => {
    expect(secondsUntilCap(0)).toBe(RECORDING_MAX_DURATION_SEC);
    expect(secondsUntilCap(60)).toBe(RECORDING_MAX_DURATION_SEC - 60);
  });

  it('floors at 0 past the cap', () => {
    expect(secondsUntilCap(RECORDING_MAX_DURATION_SEC)).toBe(0);
    expect(secondsUntilCap(RECORDING_MAX_DURATION_SEC + 100)).toBe(0);
  });

  it('respects a custom cap', () => {
    expect(secondsUntilCap(10, 60)).toBe(50);
    expect(secondsUntilCap(120, 60)).toBe(0);
  });
});

describe('shouldStopRecordingOnAppState', () => {
  it('stops when active recording goes to background', () => {
    expect(shouldStopRecordingOnAppState('active', 'background', true)).toBe(true);
  });

  it('stops when active recording becomes inactive', () => {
    expect(shouldStopRecordingOnAppState('active', 'inactive', true)).toBe(true);
  });

  it('does nothing when not recording', () => {
    expect(shouldStopRecordingOnAppState('active', 'background', false)).toBe(false);
    expect(shouldStopRecordingOnAppState('active', 'inactive', false)).toBe(false);
  });

  it('does nothing when staying active', () => {
    expect(shouldStopRecordingOnAppState('active', 'active', true)).toBe(false);
  });

  it('suppresses no-op repeats (same prev and next)', () => {
    expect(shouldStopRecordingOnAppState('background', 'background', true)).toBe(false);
    expect(shouldStopRecordingOnAppState('inactive', 'inactive', true)).toBe(false);
  });

  it('still stops when prev is unknown — Android cold start case', () => {
    expect(shouldStopRecordingOnAppState('unknown', 'background', true)).toBe(true);
    expect(shouldStopRecordingOnAppState('unknown', 'inactive', true)).toBe(true);
  });

  it('stops when transitioning between background and inactive', () => {
    expect(shouldStopRecordingOnAppState('inactive', 'background', true)).toBe(true);
    expect(shouldStopRecordingOnAppState('background', 'inactive', true)).toBe(true);
  });

  it('does nothing when foregrounding', () => {
    expect(shouldStopRecordingOnAppState('background', 'active', true)).toBe(false);
    expect(shouldStopRecordingOnAppState('inactive', 'active', true)).toBe(false);
  });
});

describe('pcmCaptureTuning', () => {
  // @fugood/react-native-audio-pcm-stream's Android module discards the first two
  // buffers after start() ("skip first 2 buffers to eliminate click sound") and its
  // stop() is a void flag-set, so the buffer in flight when JS stops is emitted after
  // stop() has resolved. Head loss and tail clip are therefore BOTH proportional to the
  // buffer size (GOO-483). At 16 kHz / 16-bit / mono one byte-pair is one sample, so
  // bytes ÷ 32 000 = seconds.
  it('measures a buffer in milliseconds of audio', () => {
    expect(pcmBufferDurationMs(16 * 1024)).toBe(512);
    expect(pcmBufferDurationMs(2048)).toBe(64);
    expect(pcmBufferDurationMs(0)).toBe(0);
  });

  it('keeps Android head loss under a fifth of a second', () => {
    const { bufferSize } = pcmCaptureTuning('android');
    expect(bufferSize).toBe(ANDROID_PCM_BUFFER_BYTES);
    // Two buffers are discarded by the native module before the first emit.
    expect(2 * pcmBufferDurationMs(bufferSize)).toBeLessThan(200);
  });

  it('drains the in-flight Android buffer before the listener is removed', () => {
    const { bufferSize, stopDrainMs } = pcmCaptureTuning('android');
    expect(stopDrainMs).toBe(ANDROID_PCM_STOP_DRAIN_MS);
    // The native read that was blocking when stop() flipped the flag still emits once
    // it returns; the drain must outlast that read with room for the bridge hop, and
    // it also covers the thread's release() so a restart cannot race it.
    expect(stopDrainMs).toBeGreaterThanOrEqual(2 * pcmBufferDurationMs(bufferSize));
    expect(stopDrainMs).toBeLessThanOrEqual(500);
  });

  // iOS RNLiveAudioStream.m has none of these behaviours; leave the tuning that has
  // shipped there untouched.
  it('leaves iOS and everything else exactly as shipped', () => {
    for (const os of ['ios', 'web', 'macos']) {
      expect(pcmCaptureTuning(os)).toEqual({ bufferSize: DEFAULT_PCM_BUFFER_BYTES, stopDrainMs: 0 });
    }
    expect(DEFAULT_PCM_BUFFER_BYTES).toBe(16 * 1024);
  });

  it('uses the sample rate the WAV is built at', () => {
    expect(PCM_SAMPLE_RATE).toBe(16000);
  });

  it('has a user-facing message for an init failure rather than the native string', () => {
    expect(PCM_INIT_FAILED_MESSAGE).toMatch(/could not start recording/i);
    expect(PCM_INIT_FAILED_MESSAGE).not.toMatch(/AudioRecord/);
  });
});

describe('appStateAutoStopGraceMs', () => {
  // Android emits 'background' from onHostPause for ANY Activity pause — a permission
  // dialog, the Google account picker, the Play Billing sheet, the share sheet — and
  // never emits 'inactive'. A paused-but-visible app is still capturing, so the take
  // must survive a dialog and end only if the app really stays away (GOO-482). 10 s is
  // the owner's call (GOO-742): long enough to answer a dialog; a real departure on
  // Android 10+ ends sooner, when the OS silences the mic.
  it('gives Android a grace window long enough to answer a dialog', () => {
    expect(appStateAutoStopGraceMs('android')).toBe(ANDROID_AUTO_STOP_GRACE_MS);
    expect(ANDROID_AUTO_STOP_GRACE_MS).toBe(10_000);
  });

  // iOS distinguishes 'inactive' (control centre, incoming call) from 'background', and
  // both already meant "stop now" under Decision 013. Leave that behaviour untouched.
  it('stops immediately on every other platform', () => {
    expect(appStateAutoStopGraceMs('ios')).toBe(0);
    expect(appStateAutoStopGraceMs('web')).toBe(0);
    expect(appStateAutoStopGraceMs('macos')).toBe(0);
  });
});

describe('appStateAutoStopAction', () => {
  const GRACE = 10_000;

  it('stops immediately when there is no grace window', () => {
    expect(appStateAutoStopAction('active', 'background', true, false, 0, 0)).toBe('stop');
    expect(appStateAutoStopAction('active', 'inactive', true, false, 0, 0)).toBe('stop');
  });

  it('arms a deferred stop instead of stopping when a grace window applies', () => {
    expect(appStateAutoStopAction('active', 'background', true, false, GRACE, 0)).toBe('arm');
  });

  it('cancels the pending stop when the app comes back inside the grace window', () => {
    expect(appStateAutoStopAction('background', 'active', true, true, GRACE, GRACE - 1)).toBe('cancel');
  });

  // Android pauses JS timers while the app is away, so the armed timer never fires and the
  // return is the first chance to notice the take outlasted its grace (GOO-742).
  it('stops on the return when the app was away for the whole grace window or longer', () => {
    expect(appStateAutoStopAction('background', 'active', true, true, GRACE, GRACE)).toBe('stop');
    expect(appStateAutoStopAction('background', 'active', true, true, GRACE, 60_000)).toBe('stop');
  });

  it('does not re-arm while a stop is already pending', () => {
    // Android can re-emit 'background' (e.g. a second dialog) before the first grace
    // window has elapsed; the first departure is the one that counts.
    expect(appStateAutoStopAction('unknown', 'background', true, true, GRACE, 0)).toBe('none');
  });

  it('never acts when nothing is recording', () => {
    expect(appStateAutoStopAction('active', 'background', false, false, GRACE, 0)).toBe('none');
    expect(appStateAutoStopAction('active', 'background', false, false, 0, 0)).toBe('none');
  });

  it('ignores a return to active when nothing is pending', () => {
    expect(appStateAutoStopAction('background', 'active', true, false, GRACE, 60_000)).toBe('none');
  });

  it('ignores no-op repeats and plain foregrounding', () => {
    expect(appStateAutoStopAction('background', 'background', true, false, GRACE, 0)).toBe('none');
    expect(appStateAutoStopAction('active', 'active', true, false, 0, 0)).toBe('none');
  });
});

describe('liveTakeDeadline', () => {
  // Checked on every PCM chunk: the stream keeps delivering while Android has JS timers
  // paused, so it is the clock that still runs while the app is away (GOO-742).
  const START = 1_000_000;
  const GRACE = 10_000;
  const CAP_MS = RECORDING_MAX_DURATION_SEC * 1000;

  it('lets a take run while it is inside its cap and not away', () => {
    expect(liveTakeDeadline(START + 60_000, START, null, GRACE)).toBe('none');
  });
  it('ends a take that has been away for the whole grace window', () => {
    expect(liveTakeDeadline(START + 70_000, START, START + 60_000, GRACE)).toBe('departed');
    expect(liveTakeDeadline(START + 69_999, START, START + 60_000, GRACE)).toBe('none');
  });
  it('caps a take by the clock, not by timer ticks', () => {
    expect(liveTakeDeadline(START + CAP_MS, START, null, GRACE)).toBe('capped');
    expect(liveTakeDeadline(START + CAP_MS - 1, START, null, GRACE)).toBe('none');
  });
  it('treats a departure that outlasted its grace as the reason, even past the cap', () => {
    // The take is cut at the departure, which comes before the cap.
    expect(liveTakeDeadline(START + CAP_MS + 1, START, START + CAP_MS - 20_000, GRACE)).toBe('departed');
  });
  it('caps a take whose departure grace would only run out after the cap', () => {
    // Left 5 s before the cap: the cap comes first, and the take is still cut where it was left.
    expect(liveTakeDeadline(START + CAP_MS, START, START + CAP_MS - 5_000, GRACE)).toBe('capped');
    expect(liveTakeDeadline(START + CAP_MS + 6_000, START, START + CAP_MS - 5_000, GRACE)).toBe('capped');
  });
  it('never counts a clock set backwards as time away', () => {
    expect(liveTakeDeadline(START + 1000, START, START + 60_000, GRACE)).toBe('none');
  });
});

describe('elapsedSeconds', () => {
  it('counts whole seconds on the wall clock', () => {
    expect(elapsedSeconds(1000, 1000)).toBe(0);
    expect(elapsedSeconds(1000, 3999)).toBe(2);
    expect(elapsedSeconds(1000, 4000)).toBe(3);
  });
  it('never goes negative when the clock is set backwards', () => {
    expect(elapsedSeconds(5000, 1000)).toBe(0);
  });
});

describe('normalizeRecordingError', () => {
  it('uses Error.message when available', () => {
    expect(normalizeRecordingError(new Error('boom'), 'fallback')).toBe('boom');
  });

  it('uses the string itself when given a string', () => {
    expect(normalizeRecordingError('mic busy', 'fallback')).toBe('mic busy');
  });

  it('falls back when given an empty string', () => {
    expect(normalizeRecordingError('', 'fallback')).toBe('fallback');
  });

  it('falls back when given Error without message', () => {
    const e = new Error('');
    expect(normalizeRecordingError(e, 'fallback')).toBe('fallback');
  });

  it('falls back for unknown error shapes', () => {
    expect(normalizeRecordingError({ code: 500 }, 'fallback')).toBe('fallback');
    expect(normalizeRecordingError(null, 'fallback')).toBe('fallback');
    expect(normalizeRecordingError(undefined, 'fallback')).toBe('fallback');
    expect(normalizeRecordingError(42, 'fallback')).toBe('fallback');
  });
});

describe('extractTranscription', () => {
  it('returns trimmed text from the result field', () => {
    expect(extractTranscription({ result: '  hello world  ' })).toBe('hello world');
  });

  it('returns trimmed text from the text field', () => {
    expect(extractTranscription({ text: '  hi  ' })).toBe('hi');
  });

  it('prefers result over text when both non-empty', () => {
    expect(extractTranscription({ result: 'primary', text: 'secondary' })).toBe('primary');
  });

  it('falls back to text when result is an empty string', () => {
    expect(extractTranscription({ result: '', text: 'fallback' })).toBe('fallback');
  });

  it('falls back to text when result is only whitespace', () => {
    expect(extractTranscription({ result: '   \n  ', text: 'real text' })).toBe('real text');
  });

  it('returns empty string for null or undefined input', () => {
    expect(extractTranscription(null)).toBe('');
    expect(extractTranscription(undefined)).toBe('');
  });

  it('returns empty string when neither field is present', () => {
    expect(extractTranscription({})).toBe('');
  });

  it('returns empty string when both fields are empty', () => {
    expect(extractTranscription({ result: '', text: '' })).toBe('');
    expect(extractTranscription({ result: '   ', text: '   ' })).toBe('');
  });

  it('treats whisper non-speech markers as empty (no entry from silence)', () => {
    expect(extractTranscription({ result: '[BLANK_AUDIO]' })).toBe('');
    expect(extractTranscription({ result: '[ Silence ]' })).toBe('');
    expect(extractTranscription({ result: '(music)' })).toBe('');
    expect(extractTranscription({ result: ' [BLANK_AUDIO] \n [BLANK_AUDIO] ' })).toBe('');
  });

  it('falls back past a non-speech result to a real-speech text', () => {
    expect(extractTranscription({ result: '[BLANK_AUDIO]', text: 'real words' })).toBe('real words');
  });

  it('keeps real speech and strips embedded markers', () => {
    expect(extractTranscription({ result: 'hello [BLANK_AUDIO] world' })).toBe('hello world');
  });
});

describe('stripNonSpeechMarkers', () => {
  it('removes bracketed and parenthesized annotations', () => {
    expect(stripNonSpeechMarkers('[BLANK_AUDIO]')).toBe('');
    expect(stripNonSpeechMarkers('(silence)')).toBe('');
    expect(stripNonSpeechMarkers('hi [MUSIC] there')).toBe('hi there');
  });

  it('collapses whitespace and trims', () => {
    expect(stripNonSpeechMarkers('  hello   world  ')).toBe('hello world');
  });

  it('leaves plain speech untouched', () => {
    expect(stripNonSpeechMarkers('just talking')).toBe('just talking');
  });
});

describe('whisper download retry constants', () => {
  it('allows more than one attempt so a single transient failure is not fatal', () => {
    expect(WHISPER_DOWNLOAD_MAX_ATTEMPTS).toBeGreaterThan(1);
  });

  it('caps the backoff at or above the base delay', () => {
    expect(WHISPER_DOWNLOAD_BACKOFF_BASE_MS).toBeGreaterThan(0);
    expect(WHISPER_DOWNLOAD_BACKOFF_MAX_MS).toBeGreaterThanOrEqual(
      WHISPER_DOWNLOAD_BACKOFF_BASE_MS,
    );
  });
});

describe('isTransientHttpStatus', () => {
  it('treats gateway/server errors (5xx) as transient', () => {
    expect(isTransientHttpStatus(500)).toBe(true);
    expect(isTransientHttpStatus(502)).toBe(true);
    expect(isTransientHttpStatus(503)).toBe(true);
    expect(isTransientHttpStatus(504)).toBe(true); // the GOODPARTS-IOS-12 HF timeout
    expect(isTransientHttpStatus(599)).toBe(true);
  });

  it('treats request-timeout, too-early, and rate-limit as transient', () => {
    expect(isTransientHttpStatus(408)).toBe(true);
    expect(isTransientHttpStatus(425)).toBe(true);
    expect(isTransientHttpStatus(429)).toBe(true);
  });

  it('treats range-not-satisfiable (416) as transient — a stale-resume mismatch that a fresh re-download clears', () => {
    expect(isTransientHttpStatus(416)).toBe(true);
  });

  it('treats client errors and success as non-transient', () => {
    expect(isTransientHttpStatus(200)).toBe(false);
    expect(isTransientHttpStatus(301)).toBe(false);
    expect(isTransientHttpStatus(404)).toBe(false);
    expect(isTransientHttpStatus(499)).toBe(false);
    expect(isTransientHttpStatus(600)).toBe(false);
  });
});

describe('isRetryableDownloadError', () => {
  it('retries network-ish failures regardless of Error casing', () => {
    expect(isRetryableDownloadError(new Error('Network request failed'))).toBe(true);
    expect(isRetryableDownloadError(new Error('The request timed out'))).toBe(true);
    expect(isRetryableDownloadError(new Error('connection reset by peer'))).toBe(true);
    expect(isRetryableDownloadError(new Error('502 Bad Gateway'))).toBe(true);
  });

  it('retries the iOS NSURL connection/DNS transport faults (GOODPARTS-IOS-12)', () => {
    // The strings RN wraps from NSError.description under CDN/DNS hiccups.
    expect(
      isRetryableDownloadError(new Error('Unable to download file: Could not connect to the server.')),
    ).toBe(true);
    expect(
      isRetryableDownloadError(
        new Error('A server with the specified hostname could not be found.'),
      ),
    ).toBe(true);
    expect(isRetryableDownloadError(new Error('The network connection was lost.'))).toBe(true);
    expect(isRetryableDownloadError(new Error('The Internet connection appears to be offline.'))).toBe(
      true,
    );
  });

  it('retries the Android java.net connection/DNS transport faults', () => {
    expect(
      isRetryableDownloadError(new Error('Failed to connect to huggingface.co/13.33.1.2:443')),
    ).toBe(true);
    expect(
      isRetryableDownloadError(new Error('Unable to resolve host "huggingface.co": No address associated with hostname')),
    ).toBe(true);
  });

  it('retries a plain (non-Error) rejection whose text is network-ish', () => {
    expect(isRetryableDownloadError('socket hang up')).toBe(true);
  });

  it('retries an incomplete-download failure so a truncated body re-downloads', () => {
    expect(
      isRetryableDownloadError(
        new Error('The voice model download was incomplete. Please try again on Wi-Fi.'),
      ),
    ).toBe(true);
  });

  it('does not retry a fatal or unrecognized error', () => {
    expect(isRetryableDownloadError(new Error('No space left on device'))).toBe(false);
    // Resume-onto-missing-file native faults must stay terminal, not loop — the
    // stale-state fix prevents them at the source rather than retrying them.
    expect(isRetryableDownloadError(new Error('cannot open file'))).toBe(false);
    expect(isRetryableDownloadError(new Error('no such file or directory'))).toBe(false);
    expect(isRetryableDownloadError(new Error('resume data is invalid'))).toBe(false);
    expect(isRetryableDownloadError(new Error(''))).toBe(false);
    expect(isRetryableDownloadError(null)).toBe(false);
    expect(isRetryableDownloadError({ code: 42 })).toBe(false);
  });
});

describe('shouldResumeIncompleteDownload', () => {
  it('keeps a non-empty partial file so the next attempt can resume it', () => {
    expect(shouldResumeIncompleteDownload(1, WHISPER_MODEL_BYTES)).toBe(true);
    expect(
      shouldResumeIncompleteDownload(WHISPER_MODEL_BYTES - 1, WHISPER_MODEL_BYTES),
    ).toBe(true);
  });

  it('restarts when the file is empty, complete, or oversized', () => {
    expect(shouldResumeIncompleteDownload(0, WHISPER_MODEL_BYTES)).toBe(false);
    expect(shouldResumeIncompleteDownload(WHISPER_MODEL_BYTES, WHISPER_MODEL_BYTES)).toBe(false);
    expect(
      shouldResumeIncompleteDownload(WHISPER_MODEL_BYTES + 1, WHISPER_MODEL_BYTES),
    ).toBe(false);
  });
});

describe('whisperDownloadBackoffMs', () => {
  it('grows exponentially from the base delay (zero jitter → full delay)', () => {
    const noJitter = () => 1;
    expect(whisperDownloadBackoffMs(1, noJitter, 1000, 60000)).toBe(1000);
    expect(whisperDownloadBackoffMs(2, noJitter, 1000, 60000)).toBe(2000);
    expect(whisperDownloadBackoffMs(3, noJitter, 1000, 60000)).toBe(4000);
  });

  it('caps the exponential growth at the max delay', () => {
    const noJitter = () => 1;
    expect(whisperDownloadBackoffMs(10, noJitter, 1000, 5000)).toBe(5000);
  });

  it('applies full jitter within [0, capped]', () => {
    expect(whisperDownloadBackoffMs(3, () => 0, 1000, 60000)).toBe(0);
    expect(whisperDownloadBackoffMs(3, () => 0.5, 1000, 60000)).toBe(2000);
  });

  it('clamps an out-of-range jitter source into the window', () => {
    expect(whisperDownloadBackoffMs(1, () => 5, 1000, 60000)).toBe(1000);
    expect(whisperDownloadBackoffMs(1, () => -5, 1000, 60000)).toBe(0);
  });

  it('defaults to the module backoff window', () => {
    const value = whisperDownloadBackoffMs(1, () => 1);
    expect(value).toBe(
      Math.min(WHISPER_DOWNLOAD_BACKOFF_BASE_MS, WHISPER_DOWNLOAD_BACKOFF_MAX_MS),
    );
  });

  it('uses Math.random by default, staying within the first-attempt window', () => {
    const value = whisperDownloadBackoffMs(1);
    expect(value).toBeGreaterThanOrEqual(0);
    expect(value).toBeLessThanOrEqual(WHISPER_DOWNLOAD_BACKOFF_BASE_MS);
  });
});

// ---------------------------------------------------------------------------
// GOO-501 — free-space gate + honest storage-failure classification.
// ---------------------------------------------------------------------------

describe('model download free-space gate (GOO-501)', () => {
  const MB = 1024 * 1024;

  it('requires the full model plus headroom on a fresh download', () => {
    // 148 MB model + write headroom (temp file, resume bookkeeping). 200 MB free
    // comfortably clears it; 100 MB cannot hold the model at all.
    expect(hasEnoughDiskForModelDownload(200 * MB, 0)).toBe(true);
    expect(hasEnoughDiskForModelDownload(100 * MB, 0)).toBe(false);
  });

  it('only requires the REMAINING bytes when resuming a partial download', () => {
    // 140 MB already on disk: needing another ~200 MB free would wrongly block
    // the resume that finishes the last 8 MB.
    expect(hasEnoughDiskForModelDownload(60 * MB, 140 * MB)).toBe(true);
  });

  it('fails open when the free-space probe itself failed', () => {
    // A probe error must not block the download — the write will surface a real
    // ENOSPC if space is genuinely short.
    expect(hasEnoughDiskForModelDownload(null, 0)).toBe(true);
  });

  it('publishes the headroom constant the copy references', () => {
    expect(WHISPER_DOWNLOAD_HEADROOM_BYTES).toBe(50 * MB);
  });
});

describe('isStorageError (GOO-501)', () => {
  it('recognises the platform disk-full signatures', () => {
    for (const message of [
      'ENOSPC: no space left on device',
      'write failed: No space left on device (28)',
      'NSFileWriteOutOfSpaceError: the volume is out of space',
      'There is not enough space to download the file',
      'Disk full while writing chunk',
    ]) {
      expect(isStorageError(new Error(message))).toBe(true);
    }
  });

  it('does not classify network or generic failures as storage', () => {
    expect(isStorageError(new Error('Network request failed'))).toBe(false);
    expect(isStorageError(new Error('404 not found'))).toBe(false);
    expect(isStorageError(null)).toBe(false);
  });

  it('storage errors are never retryable', () => {
    // The retry loop must break immediately — looping cannot free disk space.
    expect(isRetryableDownloadError(new Error('ENOSPC: no space left on device'))).toBe(false);
  });
});

describe('MODEL_STORAGE_MESSAGE (GOO-501)', () => {
  it('blames storage, names the amount, and never mentions Wi-Fi', () => {
    expect(MODEL_STORAGE_MESSAGE).toContain('200 MB');
    expect(MODEL_STORAGE_MESSAGE).not.toMatch(/wi[-‑‐]?fi/i);
  });

  it('is itself classified as a storage error when rethrown', () => {
    // A wrapped rethrow of the stable copy must not lose its classification.
    expect(isStorageError(new Error(MODEL_STORAGE_MESSAGE))).toBe(true);
  });
});

describe('audioFocusStopAction (GOO-500)', () => {
  it('ends the take when another app takes the microphone/audio focus', () => {
    // A phone call surfaces as transient loss; a media app grabbing full focus
    // as loss. Both silence the mic at the HAL — keeping the take running would
    // produce a silent WAV with no explanation.
    expect(audioFocusStopAction('loss')).toBe('stop');
    expect(audioFocusStopAction('transient-loss')).toBe('stop');
  });

  it('ignores focus events that do not silence the mic', () => {
    // Ducking lowers PLAYBACK volume only; gain means focus came back.
    expect(audioFocusStopAction('transient-loss-duck')).toBe('none');
    expect(audioFocusStopAction('gain')).toBe('none');
    expect(audioFocusStopAction('unknown')).toBe('none');
  });
});

describe('startAppStateBaseline (GOO-747)', () => {
  it('compares a starting take with the state at the tap', () => {
    // The app left while the start prepared: the commit must still see the departure.
    expect(startAppStateBaseline('active', 'background')).toBe('active');
    expect(startAppStateBaseline('active', 'active')).toBe('active');
  });

  it('compares from an app still inactive after the start prepared (the iOS permission prompt)', () => {
    expect(startAppStateBaseline('active', 'inactive')).toBe('inactive');
  });
});

describe('focusStopReason (GOO-742)', () => {
  it('reports a mic silenced after the app left as leaving the app', () => {
    expect(focusStopReason('silenced', true)).toBe('backgrounded');
  });

  it('keeps every other stop-worthy focus change an interruption', () => {
    expect(focusStopReason('silenced', false)).toBe('interrupted');
    expect(focusStopReason('transient-loss', true)).toBe('interrupted');
    expect(focusStopReason('loss', true)).toBe('interrupted');
  });
});

describe('audioFocusStopAction — silenced (GOO-500 review)', () => {
  it('ends the take when the HAL reports our capture client silenced', () => {
    // Covers the call-BEFORE-take ordering: a focus request denied mid-call
    // never enters the focus stack, so no loss event ever fires — the silenced
    // recording-config callback is the only honest signal.
    expect(audioFocusStopAction('silenced')).toBe('stop');
  });
});

// GOO-684: this is the one place every caught recording error becomes words, so the consent
// refusal has to be translated here or the user is shown the bare server token.
it('translates a consent refusal instead of showing the raw server code', () => {
  const copy = normalizeRecordingError(new Error('processing_withdrawn [code=P0001]'), 'fallback');
  expect(copy).not.toContain('processing_withdrawn');
  expect(copy).not.toContain('P0001');
  expect(copy.toLowerCase()).toContain('existing entries');
});

it('still passes an ordinary error message through unchanged', () => {
  expect(normalizeRecordingError(new Error('Network request failed'), 'fallback'))
    .toBe('Network request failed');
});
