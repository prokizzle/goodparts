/**
 * Turning expo-updates failures into Sentry reports (GOO-533).
 *
 * An update check or download that failed used to vanish: `checkAndFetchUpdate` returned
 * `'error'` and its caller dropped it, and the native launch check never reached JS at all. An
 * update server unreachable for a week looked exactly like a healthy one.
 *
 * Both kinds of check run through expo-updates' native state machine, which publishes the last
 * `checkError` and `downloadError` on its context. It clears each one only when a later check or
 * download succeeds, not when a new attempt starts. So a failure is new when its phase goes from
 * no error to an error; while it stays set, a different message is the same outage worded again
 * (on Android the launch check and a JS check word one outage differently), and is only worth a
 * breadcrumb.
 *
 * Whether a new failure becomes an event depends on the device, which is `startOtaMonitoring`'s
 * business: an offline device failing to reach the server is expected. What this module decides
 * is the event's shape, including an error kind in the fingerprint, so a server that is really
 * down opens its own issue instead of joining connectivity noise.
 *
 * Pure.
 */

export type OtaFailurePhase = 'check' | 'download';

/** `network`: the request never got an answer. `http`: the server answered with an error status. */
export type OtaErrorKind = 'network' | 'http' | 'other';

/** The error fields of expo-updates' state machine context; each is `{ message }` from native. */
export interface OtaErrorContext {
  checkError?: { message?: unknown } | null;
  downloadError?: { message?: unknown } | null;
}

export interface OtaFailure {
  phase: OtaFailurePhase;
  message: string;
}

export interface OtaFailureTransitions {
  /** Phases that went from no error to an error. */
  appeared: OtaFailure[];
  /** Phases still failing, now with different wording. */
  reworded: OtaFailure[];
}

export interface OtaBuildInfo {
  channel: string | null;
  runtimeVersion: string | null;
  updateId: string | null;
}

export interface OtaFailureCapture {
  message: string;
  context: {
    level: 'warning';
    tags: Record<string, string>;
    extra: Record<string, unknown>;
    fingerprint: string[];
  };
}

const PHASES: readonly OtaFailurePhase[] = ['check', 'download'];

const MESSAGES: Record<OtaFailurePhase, string> = {
  check: 'OTA update check failed',
  download: 'OTA update download failed',
};

/**
 * Connectivity failures as iOS (NSURLError descriptions) and Android (OkHttp / java.net) word
 * them. Matched case-insensitively.
 */
const NETWORK_PATTERNS: readonly RegExp[] = [
  /offline/i,
  /timed out/i,
  /timeout/i,
  /network connection was lost/i,
  /could not connect/i,
  /failed to connect/i,
  /unable to resolve host/i,
  /hostname could not be found/i,
  /unknownhost/i,
  /connectexception/i,
  /sockettimeout/i,
  /nsurlerrordomain/i,
];

/** An HTTP error status in the message, e.g. "HTTP 503", "status code: 404", "status 500". */
const HTTP_STATUS = /\b(?:http|status(?: code)?)\s*:?\s*[45]\d\d\b/i;

/** The error's message; `unknown` for an error without one; null when there is no error. */
function failureMessage(error: { message?: unknown } | null | undefined): string | null {
  if (!error) return null;
  return typeof error.message === 'string' && error.message.length > 0 ? error.message : 'unknown';
}

export function classifyOtaError(message: string): OtaErrorKind {
  if (HTTP_STATUS.test(message)) return 'http';
  if (NETWORK_PATTERNS.some((pattern) => pattern.test(message))) return 'network';
  return 'other';
}

/**
 * Follows the state machine's errors across contexts and returns what changed since the last
 * one. Holds only the last message per phase.
 */
export function createOtaFailureTracker(): (context: OtaErrorContext) => OtaFailureTransitions {
  const current: Record<OtaFailurePhase, string | null> = { check: null, download: null };
  return (context) => {
    const appeared: OtaFailure[] = [];
    const reworded: OtaFailure[] = [];
    for (const phase of PHASES) {
      const message = failureMessage(phase === 'check' ? context.checkError : context.downloadError);
      const previous = current[phase];
      if (message !== null && previous === null) appeared.push({ phase, message });
      else if (message !== null && message !== previous) reworded.push({ phase, message });
      current[phase] = message;
    }
    return { appeared, reworded };
  };
}

export function buildOtaFailureCapture(failure: OtaFailure, build: OtaBuildInfo): OtaFailureCapture {
  const kind = classifyOtaError(failure.message);
  return {
    message: MESSAGES[failure.phase],
    context: {
      level: 'warning',
      tags: {
        module: 'ota',
        phase: failure.phase,
        error_kind: kind,
        channel: build.channel ?? 'none',
        runtime_version: build.runtimeVersion ?? 'none',
      },
      extra: { error_message: failure.message, update_id: build.updateId },
      fingerprint: ['ota-update-failed', failure.phase, kind],
    },
  };
}
