import { base64ToBytes, bytesToBase64, chunkBatches, exactArrayBuffer, joinChunks, wavHeader, wavFileChunks } from '../wav';

const bytes = (...b: number[]) => new Uint8Array(b);

describe('base64 <-> bytes', () => {
  it('round-trips arbitrary byte lengths (covers 0/1/2 padding)', () => {
    for (const arr of [[], [1], [1, 2], [1, 2, 3], [0, 255, 128, 64, 32]]) {
      const b = bytes(...arr);
      expect(Array.from(base64ToBytes(bytesToBase64(b)))).toEqual(arr);
    }
  });

  it('decodes a known base64 string', () => {
    // "Man" -> TWFu
    expect(Array.from(base64ToBytes('TWFu'))).toEqual([77, 97, 110]);
  });

  it('ignores non-base64 chars (e.g. newlines/whitespace)', () => {
    expect(Array.from(base64ToBytes('TW\nFu'))).toEqual([77, 97, 110]);
  });

  it('handles single-pad and double-pad endings', () => {
    expect(Array.from(base64ToBytes('TWE='))).toEqual([77, 97]); // "Ma"
    expect(Array.from(base64ToBytes('TQ=='))).toEqual([77]); // "M"
  });

  it('returns empty for empty input', () => {
    expect(base64ToBytes('').length).toBe(0);
    expect(bytesToBase64(new Uint8Array(0))).toBe('');
  });

  it('tolerates truncated groups (1-2 leftover chars decode to whole bytes)', () => {
    expect(base64ToBytes('Q').length).toBe(0); // 1 char -> 0 bytes
    expect(Array.from(base64ToBytes('QQ'))).toEqual([65]); // 2 chars -> 1 byte
  });
});

describe('wavHeader', () => {
  it('is 44 bytes with RIFF/WAVE/fmt/data markers and correct sizes', () => {
    const dataLen = 32000;
    const h = wavHeader(dataLen, 16000, 1, 16);
    expect(h.length).toBe(44);
    const ascii = (start: number, len: number) =>
      String.fromCharCode(...Array.from(h.slice(start, start + len)));
    expect(ascii(0, 4)).toBe('RIFF');
    expect(ascii(8, 4)).toBe('WAVE');
    expect(ascii(12, 4)).toBe('fmt ');
    expect(ascii(36, 4)).toBe('data');

    const v = new DataView(h.buffer);
    expect(v.getUint32(4, true)).toBe(36 + dataLen); // RIFF chunk size
    expect(v.getUint16(20, true)).toBe(1); // PCM
    expect(v.getUint16(22, true)).toBe(1); // mono
    expect(v.getUint32(24, true)).toBe(16000); // sample rate
    expect(v.getUint32(28, true)).toBe(16000 * 2); // byte rate = sr * blockAlign
    expect(v.getUint16(32, true)).toBe(2); // block align
    expect(v.getUint16(34, true)).toBe(16); // bits
    expect(v.getUint32(40, true)).toBe(dataLen); // data chunk size
  });

  it('uses default 16k/mono/16-bit args', () => {
    expect(wavHeader(10).length).toBe(44);
  });
});

describe('wavFileChunks (GOO-492)', () => {
  // The stop path used to assemble the whole WAV into one Uint8Array and then one
  // base64 string — a 30-minute take is 57.6 MB of PCM, 76.8 M base64 chars, and a
  // several-hundred-MB Hermes transient plus a multi-second JS freeze on low-RAM
  // devices. The writer now streams these chunks through a FileHandle instead, so
  // the peak transient is one mic chunk. This helper owns the byte math.
  it('returns the header first, then the non-empty PCM chunks, uncopied', () => {
    const a = bytes(1, 2, 3);
    const b = bytes(4, 5);
    const out = wavFileChunks([a, bytes(), b]);
    expect(out).not.toBeNull();
    expect(out).toHaveLength(3);
    // Same references — the whole point is no concatenated copy.
    expect(out![1]).toBe(a);
    expect(out![2]).toBe(b);
  });

  it('sizes the header for the total PCM byte length', () => {
    const out = wavFileChunks([bytes(1, 2, 3), bytes(4, 5)])!;
    const header = out[0];
    expect(header).toHaveLength(44);
    const v = new DataView(header.buffer, header.byteOffset, header.byteLength);
    expect(v.getUint32(40, true)).toBe(5); // data chunk size
    expect(v.getUint32(4, true)).toBe(36 + 5); // RIFF size
  });

  it('passes sample-rate and format through to the header', () => {
    const out = wavFileChunks([bytes(1, 2)], 16000, 1, 16)!;
    const v = new DataView(out[0].buffer);
    expect(v.getUint32(24, true)).toBe(16000);
    expect(v.getUint16(22, true)).toBe(1);
    expect(v.getUint16(34, true)).toBe(16);
  });

  it('returns null when there is no audio — empty chunks are not a WAV', () => {
    expect(wavFileChunks([])).toBeNull();
    expect(wavFileChunks([bytes(), bytes()])).toBeNull();
  });
});

// goodparts-bs5: the cloud upload body. supabase-js sends only a real ArrayBuffer verbatim, and a
// take is up to ~5.8 MB, so a view that already spans its whole buffer is handed over uncopied.
describe('exactArrayBuffer', () => {
  it('returns the backing buffer itself when the view spans all of it', () => {
    const bytes = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    const out = exactArrayBuffer(bytes);
    expect(out).toBe(bytes.buffer);
    expect(out).toBeInstanceOf(ArrayBuffer);
  });

  it('copies exactly the viewed bytes when the view is a slice of a larger buffer', () => {
    const backing = new Uint8Array([1, 2, 0x52, 0x49, 0x46, 0x46, 3]);
    const view = backing.subarray(2, 6);
    const out = exactArrayBuffer(view);
    expect(out).not.toBe(backing.buffer);
    expect(out).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(out))).toEqual([0x52, 0x49, 0x46, 0x46]);
  });

  it('copies when the view starts at zero but ends before its buffer does', () => {
    const view = new Uint8Array(new ArrayBuffer(8), 0, 4);
    view.set([9, 8, 7, 6]);
    const out = exactArrayBuffer(view);
    expect(out.byteLength).toBe(4);
    expect(Array.from(new Uint8Array(out))).toEqual([9, 8, 7, 6]);
  });

  it('copies out of a SharedArrayBuffer, which supabase-js would not send as raw bytes', () => {
    if (typeof SharedArrayBuffer === 'undefined') return;
    const view = new Uint8Array(new SharedArrayBuffer(2));
    view.set([5, 6]);
    const out = exactArrayBuffer(view);
    expect(out).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(out))).toEqual([5, 6]);
  });
});

// goodparts-bs5: the Stop path wrote a take with one JSI call per mic chunk (2 KB on Android, so
// ~28k calls for 30 minutes) and no yield. Batches cut the calls; the writer yields between them.
describe('chunkBatches and joinChunks', () => {
  const bytes = (...values: number[]) => new Uint8Array(values);
  const flat = (parts: Uint8Array[]) => parts.flatMap((p) => Array.from(p));
  const joined = (parts: Uint8Array[], limit: number) => Array.from(chunkBatches(parts, limit), joinChunks);

  it('groups consecutive chunks into batches of at most the limit, bytes in order', () => {
    const parts = [bytes(1, 2), bytes(3, 4), bytes(5, 6), bytes(7)];
    expect(joined(parts, 4).map((b) => Array.from(b))).toEqual([[1, 2, 3, 4], [5, 6, 7]]);
  });

  it('groups by reference and copies nothing until a group is joined', () => {
    const parts = [bytes(1, 2), bytes(3, 4), bytes(5)];
    const groups = Array.from(chunkBatches(parts, 4));
    expect(groups[0][0]).toBe(parts[0]);
    expect(groups[0][1]).toBe(parts[1]);
    expect(groups[1][0]).toBe(parts[2]);
  });

  // goodparts-bs5 review: the batches were all built before the first write, a second copy of the
  // whole take. A group is now made only when the writer asks for it.
  it('makes each group only when it is asked for', () => {
    const parts = [bytes(1), bytes(2), bytes(3)];
    const batches = chunkBatches(parts, 1);
    expect(batches.next().value).toEqual([parts[0]]);
    parts[2][0] = 9;
    expect(Array.from(batches, joinChunks).map((b) => Array.from(b))).toEqual([[2], [9]]);
  });

  it('passes a lone chunk through by reference rather than copying it', () => {
    const big = bytes(1, 2, 3, 4, 5);
    const small = bytes(6);
    const batches = joined([big, small], 4);
    expect(batches[0]).toBe(big);
    expect(batches[1]).toBe(small);
  });

  it('keeps a chunk larger than the limit whole and starts a new batch after it', () => {
    expect(joined([bytes(1), bytes(2, 3, 4, 5, 6), bytes(7), bytes(8)], 4).map((b) => Array.from(b))).toEqual([[1], [2, 3, 4, 5, 6], [7, 8]]);
  });

  it('loses and adds no byte, whatever the limit', () => {
    const parts = Array.from({ length: 37 }, (_, i) => bytes(...Array.from({ length: (i % 5) + 1 }, (__, j) => (i + j) & 255)));
    for (const limit of [1, 3, 8, 64, 10_000]) expect(flat(joined(parts, limit))).toEqual(flat(parts));
  });

  it('makes no group for no chunks', () => {
    expect(Array.from(chunkBatches([], 4))).toEqual([]);
  });
});
