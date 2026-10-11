import * as FileSystem from 'expo-file-system/legacy';
import { supabase, requireSupabaseSession } from '../../supabase/config';
import { EXPECTED_CALLER_HEADER } from '../../supabase/expectedCaller';
import { parseTranscribeResponse } from './cloudAssemblyAIParse';
import {
  isCloudVoicePausedResponse,
  isSessionMismatchResponse,
  transcribeHttpDiagnostics,
} from './transcribeDiagnostics';
import { addAppBreadcrumb } from '../sentry';
import { base64ToBytes } from '../wav';
import type { Transcriber, TranscribeOptions } from './types';

/** The caller aborted the take (see TranscribeOptions.signal): not sent, or its request dropped. */
export class TranscribeCancelledError extends Error {
  constructor() {
    super('Transcription was cancelled.');
    this.name = 'TranscribeCancelledError';
  }
}

/**
 * The live session at the point of send is not the account that recorded this take (see
 * TranscribeOptions.expectedUid): not sent. The caller's own ownership check ran before this
 * call's awaits and is now stale — this is the re-check that actually guards the request.
 */
export class TranscribeOwnershipMismatchError extends Error {
  constructor() {
    super('Transcription owner no longer matches the live session.');
    this.name = 'TranscribeOwnershipMismatchError';
  }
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
  transcribe: async (wavUri: string, opts: TranscribeOptions): Promise<string> => {
    // Every failure mode here (file read, decode, network, parse) must collapse
    // to the SAME stable, user-facing message — nothing whisper-specific or
    // network-specific should leak into the card copy. parseTranscribeResponse
    // always throws that stable message, so routing any caught error through it
    // (as the `error` arg) gives one exit path for the whole function.
    let outcome: {
      data: unknown;
      error: unknown;
      diagnostics: Awaited<ReturnType<typeof transcribeHttpDiagnostics>>;
    };
    try {
      const base64 = await FileSystem.readAsStringAsync(wavUri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      // atob() isn't reliably available across Hermes/JSC — use the
      // self-contained decoder shared with the WAV assembly path instead.
      const bytes = base64ToBytes(base64);
      // MUST be an ArrayBuffer, not the Uint8Array view. supabase-js forwards a body
      // verbatim ONLY for Blob / ArrayBuffer / FormData / string; everything else falls
      // through to `body = JSON.stringify(functionArgs)` (@supabase/functions-js
      // FunctionsClient). A Uint8Array is a TypedArray, not `instanceof ArrayBuffer`, so
      // it was being serialized to `{"0":82,"1":73,...}` and uploaded to AssemblyAI as
      // the audio file — which rejected it as `text/plain (ASCII text, with very long
      // lines, with no line terminators)`. The explicit content-type header below does
      // NOT prevent this: it sets the header, not the serialization.
      // Built explicitly rather than reaching for `bytes.buffer`: that is typed
      // ArrayBufferLike (it may be a SharedArrayBuffer, which supabase-js would NOT
      // treat as a raw body either) and can be longer than the view when the array is
      // a subarray. This is exact by construction. The extra copy is bounded by the
      // sync path's own size cap and is dwarfed by the base64 string already in memory.
      const audio = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(audio).set(bytes);
      const liveUid = await requireSupabaseSession();
      // Last check before the request (GOO-654): the WAV read above and this session resolution
      // are both awaits the caller's own ownership check ran before, so either can complete after
      // an account switch. If the live session is no longer the account this take was recorded
      // for, refuse instead of sending — the caller (recording.ts) treats this exactly like its
      // own ownership guard: parked or deferred for the take's own owner, never failed.
      if (opts.expectedUid != null && liveUid !== opts.expectedUid) {
        throw new TranscribeOwnershipMismatchError();
      }
      // A take discarded while the file was read or the session checked is not sent. This is not
      // the last await before the send (invoke reads the session token again before fetch), so
      // the signal also goes to the request: fetch refuses to send on an aborted signal and drops
      // a request already in flight.
      if (opts.signal?.aborted) throw new TranscribeCancelledError();
      // Breadcrumbs on both sides of the invoke: Android has no native HTTP breadcrumbs
      // (iOS gets CFNetwork's), so without these a failed transcribe on Android shows
      // up in Sentry with no request at all (GOO-480).
      const startedAt = Date.now();
      addAppBreadcrumb('transcribe', 'transcribe request', { bytes: audio.byteLength });
      const { data, error } = await supabase.functions.invoke('transcribe', {
        body: audio,
        // The expected-caller header is what actually closes this window (GOO-678). The check
        // above is stale by the time the request goes out — invoke reads the session token
        // again just before it fetches — so the account this take was recorded for rides ON
        // the request and the function refuses a mismatch server-side, before any audio
        // reaches AssemblyAI. Omitted rather than blank when there is none: the server reads a
        // missing header as "no expectation", same as installs on older OTA bundles.
        headers: {
          'content-type': 'application/octet-stream',
          ...(opts.expectedUid ? { [EXPECTED_CALLER_HEADER]: opts.expectedUid } : {}),
        },
        signal: opts.signal,
      });
      // A request the signal dropped comes back as a fetch error. Report it as the cancel it was,
      // not as an outage with a "no response" breadcrumb.
      if (opts.signal?.aborted) throw new TranscribeCancelledError();
      const elapsedMs = Date.now() - startedAt;
      if (!error) {
        addAppBreadcrumb('transcribe', 'transcribe response', { status: 200, elapsedMs });
        outcome = { data, error: null, diagnostics: null };
      } else {
        // Read what the Response actually said — status, cf-ray/server, a body snippet —
        // before it collapses into the stable user message. Non-HTTP errors (fetch/relay)
        // yield null and are recorded as such.
        const diagnostics = await transcribeHttpDiagnostics(error);
        // The server refused the request for exactly the reason the pre-send check above looks
        // for, having caught the switch that landed inside invoke's own session read (GOO-678).
        // Reported as the same outcome, so recording.ts parks or defers the take for its real
        // owner instead of failing it and showing an outage card for a guard working correctly.
        // Its own breadcrumb rather than the "non-2xx" one below: this is not an outage, and on
        // Android these breadcrumbs are the only record of the request at all.
        if (isSessionMismatchResponse(diagnostics)) {
          addAppBreadcrumb(
            'transcribe',
            'transcribe session mismatch',
            // 403 by construction — isSessionMismatchResponse only says yes for that status.
            { status: 403, elapsedMs },
            'warning',
          );
          throw new TranscribeOwnershipMismatchError();
        }
        // The server's cloud_voice switch is off (GOO-1019): parseTranscribeResponse below throws
        // CloudVoicePausedError for it, and the drain holds the take. Its own breadcrumb: not an
        // outage.
        if (isCloudVoicePausedResponse(diagnostics)) {
          addAppBreadcrumb('transcribe', 'transcribe cloud voice paused', { status: 503, elapsedMs }, 'info');
        } else {
          addAppBreadcrumb(
            'transcribe',
            // Two labels on purpose: "non-2xx" means a Response came back and its status is
            // in the data; "no response" means the request never produced one (fetch/relay
            // error), which is a different failure to investigate.
            diagnostics ? 'transcribe non-2xx' : 'transcribe no response',
            {
              status: diagnostics?.status ?? 'none',
              cfRay: diagnostics?.cfRay ?? 'none',
              server: diagnostics?.server ?? 'none',
              contentType: diagnostics?.contentType ?? 'none',
              bodySnippet: diagnostics?.bodySnippet ?? 'none',
              elapsedMs,
              bytes: audio.byteLength,
            },
            'warning',
          );
        }
        outcome = { data: null, error, diagnostics };
      }
    } catch (e) {
      // Not collapsed into the stable message: nothing failed, the caller stopped the take (or
      // the ownership re-check refused to send it) — both are distinguishable outcomes the
      // caller branches on, not a transcription failure.
      if (e instanceof TranscribeCancelledError || e instanceof TranscribeOwnershipMismatchError) {
        throw e;
      }
      return parseTranscribeResponse(null, e);
    }
    // Parsed OUTSIDE the try: parseTranscribeResponse throws the stable error, and a
    // throw inside the try would be caught above and re-wrapped without its diagnostics.
    return parseTranscribeResponse(outcome.data, outcome.error, outcome.diagnostics);
  },
};
