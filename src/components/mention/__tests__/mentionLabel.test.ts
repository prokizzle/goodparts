import { mentionSubtypeLabel, valenceLabel } from '../mentionLabel';

describe('mentionSubtypeLabel', () => {
  it('capitalizes the detected relationship when present', () => {
    expect(mentionSubtypeLabel({ type: 'person', relationship: 'parent' })).toBe('Parent');
    expect(mentionSubtypeLabel({ type: 'person', relationship: 'close friend' })).toBe('Close friend');
  });

  it('trims the relationship before capitalizing', () => {
    expect(mentionSubtypeLabel({ type: 'person', relationship: '  coworker ' })).toBe('Coworker');
  });

  it('falls back to the type when there is no relationship', () => {
    expect(mentionSubtypeLabel({ type: 'place', relationship: null })).toBe('place');
    expect(mentionSubtypeLabel({ type: 'person', relationship: '   ' })).toBe('person');
    expect(mentionSubtypeLabel({ type: 'situation' })).toBe('situation');
  });

  it('falls back to "person" when neither is present', () => {
    expect(mentionSubtypeLabel({})).toBe('person');
    expect(mentionSubtypeLabel({ type: '  ' })).toBe('person');
  });
});

describe('valenceLabel', () => {
  it('reads a positive valence as warm', () => {
    expect(valenceLabel(0.8)).toEqual({ label: 'Warm', tone: 'warm' });
    expect(valenceLabel(0.34)).toEqual({ label: 'Warm', tone: 'warm' });
  });

  it('reads a negative valence as tense', () => {
    expect(valenceLabel(-0.9)).toEqual({ label: 'Tense', tone: 'tense' });
  });

  it('reads a near-zero valence as neutral', () => {
    expect(valenceLabel(0)).toEqual({ label: 'Neutral', tone: 'neutral' });
    expect(valenceLabel(0.2)).toEqual({ label: 'Neutral', tone: 'neutral' });
    expect(valenceLabel(-0.33)).toEqual({ label: 'Neutral', tone: 'neutral' });
  });

  it('returns null for a missing or non-finite valence', () => {
    expect(valenceLabel(null)).toBeNull();
    expect(valenceLabel(undefined)).toBeNull();
    expect(valenceLabel(NaN)).toBeNull();
    expect(valenceLabel(Infinity)).toBeNull();
  });
});
