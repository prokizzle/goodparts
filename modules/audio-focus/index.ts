// Android-only local Expo module (see android/). iOS does not need it: the PCM
// stream's AVAudioSession category (PlayAndRecord) already pauses other audio
// and delivers interruptions natively. Consumers must import through
// src/services/audioFocus.ts, which guards platform and module availability.
export {};
