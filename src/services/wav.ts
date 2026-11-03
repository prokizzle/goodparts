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

/**
 * The bytes as a plain ArrayBuffer of exactly their length (goodparts-bs5). supabase-js sends a body
 * verbatim only for Blob, ArrayBuffer, FormData or string; it JSON-stringifies a Uint8Array. A view
 * that spans the whole of its own ArrayBuffer, as `File.bytes()` returns, is handed over uncopied.
 * A slice, a shorter view or a SharedArrayBuffer is copied out.
 */
export function exactArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const { buffer } = bytes;
  if (buffer instanceof ArrayBuffer && bytes.byteOffset === 0 && bytes.byteLength === buffer.byteLength) {
    return buffer;
  }
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return copy;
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
 * The WAV file as a sequence of byte chunks — the 44-byte header first, then the
 * non-empty PCM chunks BY REFERENCE (GOO-492). Returns null when there is no audio.
 *
 * Deliberately not an assembled buffer and not base64: a 30-minute take is 57.6 MB
 * of PCM, and the previous stop path built a second full-size Uint8Array and then a
 * 76.8-million-char base64 string to hand across the bridge — a several-hundred-MB
 * Hermes transient and a multi-second JS freeze, OOM/LMK territory on 3–4 GB
 * devices. The writer streams these chunks through a FileHandle instead, so the
 * peak transient on stop is one mic chunk.
 */
export function wavFileChunks(
  pcmChunks: Uint8Array[],
  sampleRate = 16000,
  channels = 1,
  bitsPerSample = 16,
): Uint8Array[] | null {
  const parts = pcmChunks.filter((p) => p.length > 0);
  const dataLength = parts.reduce((n, p) => n + p.length, 0);
  if (dataLength === 0) return null;
  return [wavHeader(dataLength, sampleRate, channels, bitsPerSample), ...parts];
}

/**
 * Groups consecutive chunks into batches of at most `maxBytes` (goodparts-bs5), one group at a time
 * and as references: nothing is copied here. A chunk larger than the limit is a group of its own.
 * The writer joins each group only when it writes it (joinChunks), so a take never has a second
 * full copy in memory.
 */
export function* chunkBatches(chunks: readonly Uint8Array[], maxBytes: number): Generator<Uint8Array[]> {
  let current: Uint8Array[] = [];
  let size = 0;
  for (const chunk of chunks) {
    if (current.length > 0 && size + chunk.length > maxBytes) {
      yield current;
      current = [];
      size = 0;
    }
    current.push(chunk);
    size += chunk.length;
  }
  if (current.length > 0) yield current;
}

/** One buffer of the group's bytes, in order. A lone chunk is returned as it is, not copied. */
export function joinChunks(parts: Uint8Array[]): Uint8Array {
  if (parts.length === 1) return parts[0];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}
