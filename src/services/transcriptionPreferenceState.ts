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
 *  on-device. Flags off ⇒ always whisper (production default until compliance). */
export function resolveEffectiveEngine(input: {
  choice: TranscriptionChoice | null;
  cloudEnabled: boolean;
}): EffectiveEngine {
  if (!input.cloudEnabled) return 'whisperOnDevice';
  if (input.choice === 'onDevice') return 'whisperOnDevice';
  return 'cloudAssemblyAI';
}

/** Just-in-time consent: prompt only before a first cloud upload with no prior consent. */
export function shouldPromptCloudConsent(input: {
  engine: EffectiveEngine;
  consentGrantedAt: number | null;
}): boolean {
  return input.engine === 'cloudAssemblyAI' && input.consentGrantedAt === null;
}
