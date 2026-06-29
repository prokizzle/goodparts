# Realtime transcription (whisper.rn RealtimeTranscriber)

**Date:** 2026-06-28
**Status:** Approved design
**Why:** Android can't record WAV via expo-audio (`AndroidOutputFormat` has no PCM/WAV; encoders are AMR/AAC only), so `whisper.rn`'s file `transcribe()` rejects it with "Invalid WAV file." Rather than add a PCM-recorder + WAV-writer just for Android, unify both platforms on `whisper.rn`'s realtime transcriber, which captures PCM natively and transcribes **while recording** — also removing the slow post-stop transcription wait.

## Decisions (confirmed with user)
- **Both platforms** on realtime (replaces the working iOS file path → must re-verify iOS).
- **Show the live transcript** on screen while recording.
- **No VAD** (vadContext is optional) → time-based slicing, no second model download.
- **No `fs`** (optional) → no `react-native-fs`; we don't persist the audio file today.

## New dependency
- `@fugood/react-native-audio-pcm-stream` — backs `AudioPcmStreamAdapter` (cross-platform PCM mic). Native module → **dev-client rebuild required**.

## API (whisper.rn 0.6.0)
```
import { RealtimeTranscriber } from 'whisper.rn/realtime-transcription';
import { AudioPcmStreamAdapter } from 'whisper.rn/realtime-transcription/adapters';

const transcriber = new RealtimeTranscriber(
  { whisperContext, audioStream: new AudioPcmStreamAdapter() },   // no vadContext, no fs
  { audioSliceSec: 30, audioMinSec: 1, transcribeOptions: { language: 'en' }, promptPreviousSlices: true },
  { onTranscribe, onSliceTranscriptionStabilized, onStatusChange, onError },
);
await transcriber.start();  // mic streams PCM → whisper transcribes each ~30s slice live
await transcriber.stop();   // finalize last slice → full transcript
```
Transcript assembly: `onSliceTranscriptionStabilized(text)` appends finalized slices; `onTranscribe(event)` updates the live tail. Final = finalized slices + last tail.

## Implementation — contained in `src/services/recording.ts`
Keep the existing contract that `useRecordingFlow` depends on; reimplement the body:
- `RecordingState` gains `partialTranscript: string` (the live text; always present — defaults to `''` when idle).
- `startRecording(onState, { onAutoStop, onApproachingLimit })`:
  - `ensureContext()` (existing model download/init stays — realtime needs the model).
  - build the transcriber; accumulate transcript; push `onState({ partialTranscript })` on updates.
  - wall-clock duration timer → `onState({ duration })`; auto-stop at `MAX_RECORDING_SEC`; approaching-limit warning.
  - `onState({ isRecording: true })`.
- `stopRecording(onState) → RecordingResult | null`:
  - `onState({ isRecording: false, isTranscribing: true })`.
  - `transcriber.stop()`, assemble final transcript, return `{ transcription, duration }` (or `null` if empty → "Didn't catch any speech").
- Remove `WHISPER_RECORDING_OPTIONS` + the expo-audio `AudioRecorder` path. **Keep** `isWhisperModelDownloaded`, `prefetchWhisperModel`, `ensureContext` (model lifecycle).
- iOS audio session: verify whether `@fugood/...pcm-stream` sets its own `AVAudioSession`; if not, keep a `setAudioModeAsync({ allowsRecording:true })` before start and reset after.

## UI
- `useRecordingFlow` surfaces `partialTranscript`; the journal record UI shows it live while recording (recordHero components).
- Model-download cover (just shipped) still gates first use.

## Risks
- iOS regression (re-verify the whole record→save on iOS).
- Slice-boundary word clipping (mitigated by `promptPreviousSlices`).
- Mic-session ownership now whisper.rn's, not expo-audio's.

## Test/verify
- Pure helpers (`recordingFlowMessages`, `recordingUtils`, `extractTranscription`) keep their tests; `recording.ts`/`useRecordingFlow` remain coverage-excluded.
- Manual: record on Android + iOS dev clients (needs rebuild for the new native dep).
