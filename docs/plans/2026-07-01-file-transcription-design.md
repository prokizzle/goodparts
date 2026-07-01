# Transcription: realtime streaming → full-file whisper

**Date:** 2026-07-01 · **Status:** Approved (chose A over native STT via /reasoning)

## Why
The shipped `RealtimeTranscriber` path (VAD + 30s auto-slicing + streaming
partial text) causes: recording cuts off early (VAD/auto-slice + auto-stop),
misses audio (slice-boundary + tail drops), and forces a live preview we don't
want. Realtime's only value (streaming transcript) is being removed — wrong tool.

Native STT (Apple/Android) was rejected: sends therapy audio to Apple/Google
(privacy), ~60s + silence-triggered cutoffs (reintroduces the bug), and iOS/
Android parity gaps. whisper.rn is the right library — just its *file* path.

## Design (A)
- **Capture:** stream 16kHz / mono / 16-bit PCM from the mic via
  `@fugood/react-native-audio-pcm-stream` (already a dep — backs today's realtime
  adapter). Buffer chunks in memory during recording.
- **On stop:** prepend a 44-byte WAV header, write the WAV to a temp file
  (`expo-file-system`), then whisper.rn file `transcribe(uri, { language:'en' })`
  on the complete recording. Return `{ transcription, duration }`; delete the temp file.
- **No live preview:** nothing streams; `partialTranscript` stays empty. The record
  UI already falls back to the static line when empty, and shows `RecordHeroTranscribing`
  during the post-stop transcribe. No UI change required.
- **Keep:** model lifecycle (download / ensureContext / ModelDownloadGate), the
  `useRecordingFlow` contract, max-duration cap + app-background auto-stop, Sentry.
- **Remove:** `RealtimeTranscriber` + `AudioPcmStreamAdapter`, 30s slicing, VAD,
  `partialTranscript` population, slice assembly.

## Scope
- Rewrite `src/services/recording.ts` capture/transcribe body (coverage-excluded).
- New pure helper `src/services/wav.ts` (PCM byte length → WAV header; testable).
- No store/UI changes beyond the automatic empty-preview fallback.

## Risks
- iOS audio session (same `setAudioModeAsync` guard the realtime path used).
- Memory on very long entries (~32 KB/s; fine for journal lengths).
- Re-verify record→save on both platforms (dev rebuild; no new native deps).
