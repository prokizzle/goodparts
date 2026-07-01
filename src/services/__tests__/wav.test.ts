import {
  base64ToBytes,
  bytesToBase64,
  wavHeader,
  buildWavBase64,
  buildWavBase64FromBytes,
} from '../wav';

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

describe('buildWavBase64', () => {
  it('returns null when there is no audio', () => {
    expect(buildWavBase64([])).toBeNull();
    expect(buildWavBase64([''])).toBeNull();
  });

  it('prepends a valid header and concatenates the PCM chunks', () => {
    const pcmA = bytes(1, 2, 3, 4);
    const pcmB = bytes(5, 6);
    const out = buildWavBase64([bytesToBase64(pcmA), bytesToBase64(pcmB)]);
    expect(out).not.toBeNull();
    const wav = base64ToBytes(out!);
    expect(wav.length).toBe(44 + 6);
    expect(String.fromCharCode(...Array.from(wav.slice(0, 4)))).toBe('RIFF');
    expect(new DataView(wav.buffer).getUint32(40, true)).toBe(6); // data length
    expect(Array.from(wav.slice(44))).toEqual([1, 2, 3, 4, 5, 6]); // concatenated PCM
  });
});

describe('buildWavBase64FromBytes', () => {
  it('returns null when there is no audio', () => {
    expect(buildWavBase64FromBytes([])).toBeNull();
    expect(buildWavBase64FromBytes([bytes()])).toBeNull(); // only empty chunks
  });

  it('assembles byte chunks with default 16k/mono/16-bit args', () => {
    // Called with a single arg so the default sampleRate/channels/bitsPerSample
    // params are exercised (the base64 wrapper always passes them explicitly).
    const out = buildWavBase64FromBytes([bytes(1, 2, 3, 4), bytes(5, 6)]);
    expect(out).not.toBeNull();
    const wav = base64ToBytes(out!);
    expect(wav.length).toBe(44 + 6);
    const v = new DataView(wav.buffer);
    expect(v.getUint32(24, true)).toBe(16000); // default sample rate
    expect(v.getUint16(22, true)).toBe(1); // default mono
    expect(v.getUint16(34, true)).toBe(16); // default bits
    expect(Array.from(wav.slice(44))).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
