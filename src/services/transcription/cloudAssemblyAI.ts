import * as FileSystem from 'expo-file-system/legacy';
import { supabase, ensureSupabaseAuth } from '../../supabase/config';
import { parseTranscribeResponse } from './cloudAssemblyAIParse';
import { base64ToBytes } from '../wav';
import type { Transcriber, TranscribeOptions } from './types';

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
    // Every failure mode here (file read, decode, network, parse) must collapse
    // to the SAME stable, user-facing message — nothing whisper-specific or
    // network-specific should leak into the card copy. parseTranscribeResponse
    // always throws that stable message, so routing any caught error through it
    // (as the `error` arg) gives one exit path for the whole function.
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
      await ensureSupabaseAuth();
      const { data, error } = await supabase.functions.invoke('transcribe', {
        body: audio,
        headers: { 'content-type': 'application/octet-stream' },
      });
      return parseTranscribeResponse(data, error);
    } catch (e) {
      return parseTranscribeResponse(null, e);
    }
  },
};
