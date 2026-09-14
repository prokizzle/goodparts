import { insightAccentColor, insightEyebrowLabel } from '../insightBriefSelectors';
import { Colors, ColorsDark } from '../../../design-tokens/colors';

describe('insightAccentColor (GOO-438: fill/ink duty split)', () => {
  it('a server-supplied accentColor overrides BOTH duties', () => {
    expect(insightAccentColor(Colors, { accentColor: '#ff0000' })).toEqual({
      fill: '#ff0000',
      ink: '#ff0000',
    });
  });

  it('falls back to accent for fills and accentText for ink when accentColor is undefined', () => {
    expect(insightAccentColor(Colors, { accentColor: undefined })).toEqual({
      fill: Colors.accent,
      ink: Colors.accentText,
    });
  });

  it('treats empty string as absent (the pre-split behaviour, kept)', () => {
    expect(insightAccentColor(Colors, { accentColor: '' })).toEqual({
      fill: Colors.accent,
      ink: Colors.accentText,
    });
  });

  it('resolves through the palette it is handed — dark mode gets dark tokens', () => {
    expect(insightAccentColor(ColorsDark, { accentColor: undefined })).toEqual({
      fill: ColorsDark.accent,
      ink: ColorsDark.accentText,
    });
  });
});

describe('insightEyebrowLabel', () => {
  it('uppercases a lowercase type', () => {
    expect(insightEyebrowLabel('reflection')).toBe('REFLECTION');
  });

  it('uppercases a mixed-case type', () => {
    expect(insightEyebrowLabel('weeklyBrief')).toBe('WEEKLYBRIEF');
  });

  it('returns empty string unchanged', () => {
    expect(insightEyebrowLabel('')).toBe('');
  });

  it('leaves already-uppercase type unchanged', () => {
    expect(insightEyebrowLabel('INSIGHT')).toBe('INSIGHT');
  });
});
