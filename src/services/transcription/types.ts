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
  /**
   * Aborted once the caller no longer wants this take transcribed (the user discarded it). An
   * engine that sends the audio off the device checks it before the request and passes it to the
   * request, so an aborted take is not sent and a request in flight is dropped; it then rejects.
   * An on-device engine may ignore it.
   */
  signal?: AbortSignal;
  /**
   * The account that recorded this take (GOO-654). A cloud engine that sends audio off-device
   * MUST re-check this against the live session immediately before the request: the caller's own
   * ownership check runs before this call's awaits (WAV read, session resolution), and a sign-out
   * or sign-in during one of those would otherwise send the audio under a DIFFERENT account's
   * session than the one that recorded it. Absent (or the live session agreeing) means proceed;
   * an on-device engine never sends anything and may ignore it.
   */
  expectedUid?: string | null;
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
