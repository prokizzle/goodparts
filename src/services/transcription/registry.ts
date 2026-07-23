import type { TranscriberId } from './types';
import { resolveTranscriberId } from './transcriberConfig';

/** Engines whose implementation exists TODAY. Phase 2 adds 'cloudAssemblyAI'. */
const IMPLEMENTED: readonly TranscriberId[] = ['whisperOnDevice'];

/** The active engine id given an optional stored user choice — the one place
 *  that decides which engine runs, gated by what is actually implemented. */
export function activeTranscriberId(storedChoice?: string | null): TranscriberId {
  return resolveTranscriberId(storedChoice, IMPLEMENTED);
}
