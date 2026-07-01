// Build a 16-bit PCM WAV file (as base64) from the raw base64 PCM chunks the
// @fugood/react-native-audio-pcm-stream mic emits. whisper.rn's file transcribe
// wants a real WAV; the mic gives us headerless PCM, so we prepend the 44-byte
// canonical header and concatenate. Self-contained base64 (no atob/btoa / Buffer
// dependency, so it's identical across Hermes/JSC and unit-testable).

const B64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP: Record<string, number> = {};
for (let i = 0; i < B64_ALPHABET.length; i++) B64_LOOKUP[B64_ALPHABET[i]] = i;

export function base64ToBytes(b64: string): Uint8Array {
  // Strip non-alphabet chars (incl. '=' padding + whitespace); byte length then
  // follows directly from the remaining char count (4 chars -> 3 bytes).
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const byteLen = Math.floor((clean.length * 3) / 4);
  const out = new Uint8Array(byteLen);
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const c0 = B64_LOOKUP[clean[i]]!; // clean[i] is always a valid alphabet char here
    const c1 = B64_LOOKUP[clean[i + 1]] ?? 0;
    const c2 = B64_LOOKUP[clean[i + 2]] ?? 0;
    const c3 = B64_LOOKUP[clean[i + 3]] ?? 0;
    if (p < byteLen) out[p++] = (c0 << 2) | (c1 >> 4);
    if (p < byteLen) out[p++] = ((c1 & 15) << 4) | (c2 >> 2);
    if (p < byteLen) out[p++] = ((c2 & 3) << 6) | c3;
  }
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  // Accumulate into an array and join() rather than `out += ...`: for
  // multi-megabyte WAVs (a long recording is tens of MB) repeated string
  // concatenation allocates and copies the growing buffer each iteration,
  // which is a real GC/CPU hot path on device.
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    parts.push(
      B64_ALPHABET[b0 >> 2] +
        B64_ALPHABET[((b0 & 3) << 4) | (b1 >> 4)] +
        (i + 1 < bytes.length ? B64_ALPHABET[((b1 & 15) << 2) | (b2 >> 6)] : '=') +
        (i + 2 < bytes.length ? B64_ALPHABET[b2 & 63] : '='),
    );
  }
  return parts.join('');
}

/** The canonical 44-byte PCM WAV header for `dataLength` bytes of audio. */
export function wavHeader(
  dataLength: number,
  sampleRate = 16000,
  channels = 1,
  bitsPerSample = 16,
): Uint8Array {
  const blockAlign = (channels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const buf = new ArrayBuffer(44);
  const v = new DataView(buf);
  const str = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(offset + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataLength, true); // file size - 8
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true); // fmt chunk size
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, byteRate, true);
  v.setUint16(32, blockAlign, true);
  v.setUint16(34, bitsPerSample, true);
  str(36, 'data');
  v.setUint32(40, dataLength, true);
  return new Uint8Array(buf);
}

/**
 * Assemble already-decoded PCM byte chunks into a full WAV file, returned as
 * base64 (write it with `FileSystem.writeAsStringAsync(uri, out, { encoding:
 * Base64 })`). Returns null when there is no audio.
 *
 * Taking raw bytes (rather than base64 strings) lets the recorder decode each
 * mic chunk as it arrives and hold the capture buffer as `Uint8Array`s — ~1
 * byte per PCM byte instead of ~2.67 (base64 chars in a UTF-16 JS string) — so
 * a long unattended recording keeps a much smaller live footprint.
 */
export function buildWavBase64FromBytes(
  pcmChunks: Uint8Array[],
  sampleRate = 16000,
  channels = 1,
  bitsPerSample = 16,
): string | null {
  const parts = pcmChunks.filter((p) => p.length > 0);
  const dataLength = parts.reduce((n, p) => n + p.length, 0);
  if (dataLength === 0) return null;

  const header = wavHeader(dataLength, sampleRate, channels, bitsPerSample);
  const wav = new Uint8Array(header.length + dataLength);
  wav.set(header, 0);
  let offset = header.length;
  for (const p of parts) {
    wav.set(p, offset);
    offset += p.length;
  }
  return bytesToBase64(wav);
}

/**
 * Assemble the mic's base64 PCM chunks into a full WAV file, returned as base64.
 * Convenience wrapper over `buildWavBase64FromBytes` for callers that still hold
 * base64 chunks. Returns null when there is no audio.
 */
export function buildWavBase64(
  pcmChunksBase64: string[],
  sampleRate = 16000,
  channels = 1,
  bitsPerSample = 16,
): string | null {
  return buildWavBase64FromBytes(
    pcmChunksBase64.map(base64ToBytes),
    sampleRate,
    channels,
    bitsPerSample,
  );
}
