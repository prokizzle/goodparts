import type { EffectiveEngine } from './transcriptionPreferenceState';

/**
 * Cloud transcription uploads need connectivity. When the effective engine is cloud
 * and the device is offline, queue the take for later rather than attempting an
 * upload that would fail — journaling frequently happens in low-signal moments
 * (spec §9.5). On-device whisper never needs the network, so it never queues.
 */
export function shouldQueueForLater(input: { engine: EffectiveEngine; online: boolean }): boolean {
  return input.engine === 'cloudAssemblyAI' && !input.online;
}
