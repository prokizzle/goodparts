import { Colors, ColorsDark } from '../../design-tokens/colors';
import { JOB_STATES, JOB_TYPES, type JobState, type JobType } from '../pipeline';
import { jobStateTone, jobTypeTone, stageTone } from '../jobTones';

describe('stageTone', () => {
  it.each([
    ['#8a9385', 'textMuted'],
    ['#7a8b6e', 'primary'],
    ['#5c6b5a', 'secondary'],
    ['#a07259', 'exile'],
    ['#c4956a', 'accent'],
    ['#A67A4F', 'accentDeep'],
    ['#5c8a54', 'success'],
    ['#c45b4a', 'error'],
  ] as const)('%s resolves to the palette %s in both themes', (tone, token) => {
    expect(stageTone(Colors, tone)).toBe(Colors[token]);
    expect(stageTone(ColorsDark, tone)).toBe(ColorsDark[token]);
  });

  it.each(['#123456', 'constructor'])('falls back to textMuted for %s', (tone) => {
    expect(stageTone(ColorsDark, tone)).toBe(ColorsDark.textMuted);
  });
});

describe('jobStateTone', () => {
  it.each([
    ['running', 'secondary'],
    ['queued', 'textMuted'],
    ['paused', 'accentText'],
    ['done', 'success'],
    ['failed', 'error'],
  ] as const)('%s resolves to the palette %s in both themes', (state, token) => {
    expect(jobStateTone(Colors, state)).toBe(Colors[token]);
    expect(jobStateTone(ColorsDark, state)).toBe(ColorsDark[token]);
  });

  it('covers every JOB_STATES key', () => {
    for (const state of Object.keys(JOB_STATES) as JobState[]) {
      expect(jobStateTone(ColorsDark, state)).toMatch(/^#/);
    }
  });

  it.each(['toString', 'constructor', 'bogus'])('falls back to textMuted for %s', (state) => {
    expect(jobStateTone(Colors, state as JobState)).toBe(Colors.textMuted);
  });
});

describe('jobTypeTone', () => {
  it.each([
    ['entry', 'accentDeep'],
    ['reanalysis', 'secondary'],
    ['insights', 'accent'],
    ['refinement', 'exile'],
    ['digest', 'primary'],
    ['longitudinal', 'primary'],
  ] as const)('%s resolves to the palette %s in both themes', (type, token) => {
    expect(jobTypeTone(Colors, type)).toBe(Colors[token]);
    expect(jobTypeTone(ColorsDark, type)).toBe(ColorsDark[token]);
  });

  it('covers every JOB_TYPES key', () => {
    for (const type of Object.keys(JOB_TYPES) as JobType[]) {
      expect(jobTypeTone(ColorsDark, type)).toMatch(/^#/);
    }
  });

  it.each(['valueOf', 'bogus'])('falls back to textMuted for %s', (type) => {
    expect(jobTypeTone(ColorsDark, type as JobType)).toBe(ColorsDark.textMuted);
  });
});
