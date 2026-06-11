import { insightAccentColor, insightEyebrowLabel } from '../insightBriefSelectors';
import { Colors } from '../../../design-tokens/colors';

describe('insightAccentColor', () => {
  it('returns the insight accentColor when set', () => {
    expect(insightAccentColor({ accentColor: '#ff0000' })).toBe('#ff0000');
  });

  it('falls back to Colors.accent when accentColor is undefined', () => {
    expect(insightAccentColor({ accentColor: undefined })).toBe(Colors.accent);
  });

  it('falls back to Colors.accent when accentColor is empty string', () => {
    expect(insightAccentColor({ accentColor: '' })).toBe(Colors.accent);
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
