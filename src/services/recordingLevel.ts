export interface RecordingLevel {
  level: number;
  at: number;
}

// Fixed calibration across takes; tune against device mic levels, never per-take peaks.
const METER_FLOOR_DB = -60;
const METER_CEILING_DB = -6;

/** RMS of signed little-endian PCM. A fixed dB range keeps silence honest. */
export function pcm16Level(bytes: Uint8Array): number {
  const count = Math.floor(bytes.byteLength / 2);
  if (!count) return 0;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const sample = view.getInt16(i * 2, true) / 32768;
    sum += sample * sample;
  }
  const db = 20 * Math.log10(Math.sqrt(sum / count));
  return Math.max(0, Math.min(1, (db - METER_FLOOR_DB) / (METER_CEILING_DB - METER_FLOOR_DB)));
}

/** A missing or stalled stream must not keep drawing its last loud sample. */
export function liveRecordingLevel(sample: RecordingLevel | null, now: number): number {
  if (!sample || now < sample.at || now - sample.at > 500) return 0;
  return sample.level;
}
