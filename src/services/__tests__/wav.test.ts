import { base64ToBytes, bytesToBase64, wavHeader, wavFileChunks } from '../wav';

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
