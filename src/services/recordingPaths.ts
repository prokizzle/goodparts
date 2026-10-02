import * as FileSystem from 'expo-file-system/legacy';
import { WHISPER_MODEL_FILENAME } from './whisperDownloadPolicy';

/** Base name for per-recording temp WAV files (`recording-<jobId>.wav`). */
export const RECORDING_WAV_PREFIX = 'recording';

export function whisperCacheDir(): string {
  const base = FileSystem.documentDirectory;
  if (!base) throw new Error('Document directory unavailable');
  return `${base}whisper`;
}

export function modelCachePath(): string {
  return `${whisperCacheDir()}/${WHISPER_MODEL_FILENAME}`;
}

/** Absolute file URI for a job's WAV: `${whisperCacheDir()}/recording-<jobId>.wav`. */
export function wavPathForJob(jobId: string): string {
  return `${whisperCacheDir()}/${RECORDING_WAV_PREFIX}-${jobId}.wav`;
}
