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
      await ensureSupabaseAuth();
      const { data, error } = await supabase.functions.invoke('transcribe', {
        body: bytes,
        headers: { 'content-type': 'application/octet-stream' },
      });
      return parseTranscribeResponse(data, error);
    } catch (e) {
      return parseTranscribeResponse(null, e);
    }
  },
};
