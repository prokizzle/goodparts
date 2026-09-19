import type { TranscriptionChoice } from './transcriptionPreferenceState';

export interface EngineOption {
  value: TranscriptionChoice;
  label: string;
  desc: string;
}

/** The full catalog of engine choices the Settings screen knows how to render. */
export const ALL_TRANSCRIPTION_OPTIONS: readonly EngineOption[] = [
  { value: 'cloud', label: 'Cloud · recommended', desc: 'Instant, with nothing to download.' },
  {
    value: 'onDevice',
    label: 'Private · on-device',
    desc: 'Never leaves your device and works offline. Downloads a ~148 MB model.',
  },
];

/**
 * Which engine options the Settings screen may render (GOO-654 review). With on-device
 * unselectable — v1, `ON_DEVICE_TRANSCRIPTION_SELECTABLE === false` — `resolveEffectiveEngine`
 * ignores a stored on-device choice and the runtime always uses cloud; showing Private here would
 * offer a selection that stores an inert preference while transcription stays on cloud. Hide it
 * so the screen describes only what this build actually does.
 */
export function visibleTranscriptionOptions(onDeviceSelectable: boolean): readonly EngineOption[] {
  return onDeviceSelectable
    ? ALL_TRANSCRIPTION_OPTIONS
    : ALL_TRANSCRIPTION_OPTIONS.filter((option) => option.value === 'cloud');
}

/**
 * The footnote under the engine list. On-device is only described when it is actually
 * selectable; otherwise the note must not promise a choice the build does not offer.
 */
export function transcriptionSettingsNote(cloudDisclosure: string, onDeviceSelectable: boolean): string {
  if (!onDeviceSelectable) return cloudDisclosure;
  return `${cloudDisclosure} On-device transcription keeps audio on your phone; journal text still syncs for analysis.`;
}

/** The choice this build should treat as selected: the flag can make a stored on-device
 *  choice inert, in which case the only visible (and actually active) option is cloud. */
export function effectiveDisplayedChoice(
  storedChoice: TranscriptionChoice | null,
  onDeviceSelectable: boolean,
): TranscriptionChoice {
  if (!onDeviceSelectable) return 'cloud';
  return storedChoice === 'onDevice' ? 'onDevice' : 'cloud';
}
