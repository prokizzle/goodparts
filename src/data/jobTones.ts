import type { ThemeColors } from '../design-tokens/colors';
import type { JobState, JobType } from './pipeline';

// JOB_STATES / JOB_TYPES carry static light-palette hexes as `tone`, which
// paint light ink onto the dark canvas. These map each to the palette token
// nearest its old hex, so the tone (and its `${tone}1a` tint) follows the theme.
const JOB_STATE_TONE: Record<JobState, keyof ThemeColors> = {
  running: 'secondary', // #5c6b5a
  queued: 'textMuted', // #8a9385
  paused: 'accentText', // #a07259
  done: 'success', // #5c8a54
  failed: 'error', // #c45b4a
};

const JOB_TYPE_TONE: Record<JobType, keyof ThemeColors> = {
  entry: 'accentDeep', // #a67a4f
  reanalysis: 'secondary', // #5c6b5a
  insights: 'accent', // #c4956a
  refinement: 'exile', // #a07259
  digest: 'primary', // #7a8b6e
  longitudinal: 'primary', // #7a8b6e
};

// Own-property guarded like roleCategoryToColor: state/type arrive from the
// backend, and a prototype key would otherwise return a function, not a colour.
export function jobStateTone(colors: ThemeColors, state: JobState): string {
  return Object.hasOwn(JOB_STATE_TONE, state) ? colors[JOB_STATE_TONE[state]] : colors.textMuted;
}

export function jobTypeTone(colors: ThemeColors, type: JobType): string {
  return Object.hasOwn(JOB_TYPE_TONE, type) ? colors[JOB_TYPE_TONE[type]] : colors.textMuted;
}

// PipelineStage.tone (and statusTone) use the same small set of light-palette
// hexes, so map by hex rather than by stage key; a new stage reusing one of them
// themes itself without another table entry.
const LEGACY_TONE: Record<string, keyof ThemeColors> = {
  '#8a9385': 'textMuted',
  '#7a8b6e': 'primary',
  '#5c6b5a': 'secondary',
  '#a07259': 'exile',
  '#c4956a': 'accent',
  '#a67a4f': 'accentDeep',
  '#5c8a54': 'success',
  '#c45b4a': 'error',
};

export function stageTone(colors: ThemeColors, tone: string): string {
  const key = tone.toLowerCase();
  return Object.hasOwn(LEGACY_TONE, key) ? colors[LEGACY_TONE[key]] : colors.textMuted;
}
