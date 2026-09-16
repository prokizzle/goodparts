export type TranscriptionChoice = 'cloud' | 'onDevice';

export interface TranscriptionPreference {
  choice: TranscriptionChoice | null;
  cloudConsentGrantedAt: number | null;
}

export const DEFAULT_TRANSCRIPTION_PREFERENCE: TranscriptionPreference = {
  choice: null,
  cloudConsentGrantedAt: null,
};

const CHOICES: readonly TranscriptionChoice[] = ['cloud', 'onDevice'];

function isChoice(v: unknown): v is TranscriptionChoice {
  return typeof v === 'string' && (CHOICES as readonly string[]).includes(v);
}

/** Tolerant of empty storage, corrupt JSON, and partial/legacy objects. */
export function parseTranscriptionPreference(raw: unknown): TranscriptionPreference {
  if (typeof raw !== 'object' || raw === null) return { ...DEFAULT_TRANSCRIPTION_PREFERENCE };
  const obj = raw as Record<string, unknown>;
  return {
    choice: isChoice(obj.choice) ? obj.choice : null,
    cloudConsentGrantedAt:
      typeof obj.cloudConsentGrantedAt === 'number' ? obj.cloudConsentGrantedAt : null,
  };
}

export function setChoice(
  pref: TranscriptionPreference,
  choice: TranscriptionChoice,
): TranscriptionPreference {
  return { ...pref, choice };
}

export function grantConsent(pref: TranscriptionPreference, at: number): TranscriptionPreference {
  return { ...pref, cloudConsentGrantedAt: at };
}

export type EffectiveEngine = 'whisperOnDevice' | 'cloudAssemblyAI';

/** Cloud only when the dual-flag gate is on AND the user hasn't explicitly chosen
 *  on-device. Flags off ⇒ always whisper (production default until compliance).
 *
 *  `onDeviceSelectable` (v1, GOO-574) makes a stored on-device choice inert without erasing
 *  it: while it is false the app never routes a take to whisper on the strength of a choice,
 *  and flipping it back restores whatever the user had picked. Defaults to true so the only
 *  caller that opts into the v1 behaviour is the registry — every other caller keeps the
 *  historical meaning, where an explicit choice always won.
 *
 *  It deliberately does NOT override the flag gate above: with cloud off there is no other
 *  engine to route to, so whisper remains the answer regardless. */
export function resolveEffectiveEngine(input: {
  choice: TranscriptionChoice | null;
  cloudEnabled: boolean;
  onDeviceSelectable?: boolean;
}): EffectiveEngine {
  if (!input.cloudEnabled) return 'whisperOnDevice';
  if (input.choice === 'onDevice' && input.onDeviceSelectable !== false) return 'whisperOnDevice';
  return 'cloudAssemblyAI';
}

/** Just-in-time consent: prompt only before a first cloud upload with no prior consent. */
export function shouldPromptCloudConsent(input: {
  engine: EffectiveEngine;
  consentGrantedAt: number | null;
}): boolean {
  return input.engine === 'cloudAssemblyAI' && input.consentGrantedAt === null;
}
