import * as Sentry from '@sentry/react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { deleteEntryAudio } from '../../supabase/journal';
import { withTimeout } from '../recordingAsync';
import { AUDIO_CLEANUP_TIMEOUT_MS } from '../transcriptionQueueRuntime';

/**
 * Delete a just-uploaded `entry-audio` object after the admit that was supposed
 * to claim it failed. Callers MUST gate this on `shouldDiscardUploadedAudio` —
 * it is only safe for failures that prove no entry was admitted (gate
 * rejection, a server rejection raised before the entries insert, no callback
 * wired), never for a timeout or dropped connection whose outcome is unknown.
 *
 * Without this the WAV sits in the private bucket with no entry pointing at it
 * and no worker that will ever collect it — the bucket's residency contract is
 * "transient until the worker hands the audio to the provider", which only
 * holds for objects an admitted entry references. Orphans would otherwise
 * persist indefinitely.
 *
 * STRICTLY best-effort: bounded, and every failure is swallowed after a Sentry
 * report. The caller rethrows the ORIGINAL admit error immediately after, so a
 * cleanup problem can never mask or replace the real reason the job failed, and
 * the job still lands in the existing failure path with its local WAV +
 * persisted meta retained for Retry. Retry re-uploads to the SAME object key
 * (`storageObjectKey` is stable per job), so deleting here costs a retry
 * nothing.
 */
export async function discardUploadedAudio(storagePath: string): Promise<void> {
  try {
    await withTimeout(
      deleteEntryAudio(storagePath),
      AUDIO_CLEANUP_TIMEOUT_MS,
      'Audio cleanup timed out.',
    );
  } catch (e) {
    if (__DEV__) {
      console.error('[goodparts] orphaned entry-audio cleanup failed:', {
        storagePath,
        message: (e as Error)?.message ?? String(e),
      });
    }
    // Worth knowing about — a failed cleanup means audio at rest with no entry
    // — but never worth failing the job over, so it stops here.
    Sentry.captureException(e, { tags: { flow: 'discardUploadedAudio' } });
  }
}

/**
 * PUT a job's completed WAV straight from disk to a signed Storage upload URL
 * via `expo-file-system`'s native `uploadAsync` (BINARY_CONTENT): on both iOS
 * (`URLSessionUploadTask(fromFile:)`) and Android (OkHttp `File.asRequestBody`)
 * this streams the file from disk to the network entirely on the native side —
 * the bytes are NEVER read into the JS heap.
 *
 * This replaces an earlier implementation that read the WAV into a base64
 * string (`FileSystem.readAsStringAsync`) and decoded it to a `Uint8Array`
 * before handing it to supabase-js's `upload()`. For a 30-minute take (the cap
 * this feature exists to support) that held a ~76 MB base64 JS string AND a
 * ~57 MB byte array alive simultaneously — real OOM risk on mid-range Android,
 * on exactly the long recordings the async-upload path exists to serve.
 *
 * Resolves false, having sent nothing, when `isDiscarded` is true after the size probe. That is
 * the last await before the audio leaves the device, so a discard confirmed while the target was
 * being minted or the file probed stops the upload before it starts.
 */
export async function uploadWavFile(signedUrl: string, wavUri: string, isDiscarded: () => boolean): Promise<boolean> {
  // Cheap metadata-only equivalent of the old `bytes.length === 0` guard — a
  // size probe, not a read, so it doesn't reintroduce a heap load. Guards a
  // missing/empty WAV (e.g. concurrent cleanup) rather than uploading garbage.
  const info = await FileSystem.getInfoAsync(wavUri);
  if (!info.exists || info.size === 0) {
    throw new Error('Cannot upload empty audio');
  }
  if (isDiscarded()) return false;
  const result = await FileSystem.uploadAsync(signedUrl, wavUri, {
    httpMethod: 'PUT',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'Content-Type': 'audio/wav' },
  });
  // The signed-upload endpoint resolves (doesn't reject) on a non-2xx same as
  // the model-download HTTP gate above — a non-2xx status must be treated as a
  // failed upload so it falls into the SAME retain-WAV/retry path as a thrown
  // network error, not silently treated as success.
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`Audio upload failed (HTTP ${result.status}).`);
  }
  return true;
}
