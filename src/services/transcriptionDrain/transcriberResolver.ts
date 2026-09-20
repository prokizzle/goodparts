import type { Transcriber } from '../transcription/types';

let resolveActiveTranscriber: (() => Transcriber) | null = null;

export function setActiveTranscriberResolver(fn: () => Transcriber): void {
  resolveActiveTranscriber = fn;
}

export function getActiveTranscriber(): Transcriber {
  if (!resolveActiveTranscriber) {
    throw new Error('Active transcriber resolver not configured');
  }
  return resolveActiveTranscriber();
}
