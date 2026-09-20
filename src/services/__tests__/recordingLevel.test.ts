import { pcm16Level, liveRecordingLevel } from '../recordingLevel';

function pcm(...samples: number[]): Uint8Array {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  samples.forEach((sample, i) => view.setInt16(i * 2, sample, true));
  return bytes;
}

it('maps silence and incomplete samples to zero; full-scale audio to one', () => {
  expect(pcm16Level(new Uint8Array())).toBe(0);
  expect(pcm16Level(new Uint8Array([255]))).toBe(0);
  expect(pcm16Level(pcm(0, 0))).toBe(0);
  expect(pcm16Level(pcm(1, -1))).toBe(0);
  expect(pcm16Level(pcm(32767, -32768))).toBe(1);
});

it('measures signed little-endian RMS, including sliced buffers and odd trailing bytes', () => {
  const bytes = pcm(32767, 3277, -3277, 32767);
  const level = pcm16Level(bytes.subarray(2, 6));
  expect(level).toBeCloseTo(40 / 54, 3); // approximately -20 dBFS on a -60 to -6 dB scale
  expect(pcm16Level(new Uint8Array([...pcm(3277, -3277), 255]))).toBe(level);
  expect(pcm16Level(pcm(3277, 0))).toBeLessThan(level);
});

it('lets a stalled stream go quiet instead of repeating the last loud reading', () => {
  expect(liveRecordingLevel(null, 1000)).toBe(0);
  expect(liveRecordingLevel({ level: 0.7, at: 1000 }, 1000)).toBe(0.7);
  expect(liveRecordingLevel({ level: 0.7, at: 1000 }, 1500)).toBe(0.7);
  expect(liveRecordingLevel({ level: 0.7, at: 1000 }, 1501)).toBe(0);
  expect(liveRecordingLevel({ level: 0.7, at: 1000 }, 999)).toBe(0);
});
