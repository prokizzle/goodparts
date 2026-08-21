import { mentionSubtypeLabel, valenceLabel } from '../mentionLabel';

describe('mentionSubtypeLabel', () => {
  it('capitalizes the detected relationship when present', () => {
    expect(mentionSubtypeLabel({ type: 'person', relationship: 'parent' })).toBe('Parent');
    expect(mentionSubtypeLabel({ type: 'person', relationship: 'close friend' })).toBe('Close friend');
  });

  it('trims the relationship before capitalizing', () => {
    expect(mentionSubtypeLabel({ type: 'person', relationship: '  coworker ' })).toBe('Coworker');
  });

  it('falls back to the capitalized type when there is no relationship (GOO-328)', () => {
    expect(mentionSubtypeLabel({ type: 'place', relationship: null })).toBe('Place');
    expect(mentionSubtypeLabel({ type: 'pet' })).toBe('Pet');
    expect(mentionSubtypeLabel({ type: 'person', relationship: '   ' })).toBe('Person');
    expect(mentionSubtypeLabel({ type: 'situation' })).toBe('Situation');
  });

  it("folds the legacy Firestore 'scenario' value into the situation vocabulary (GOO-461)", () => {
    // The chip rail and the kind glyph both read scenario as situation; the
    // caption must speak the same word or one card shows two vocabularies.
    expect(mentionSubtypeLabel({ type: 'scenario' })).toBe('Situation');
    expect(mentionSubtypeLabel({ type: ' Scenario ' })).toBe('Situation');
  });

  it('normalizes an all-caps value rather than leaking it through', () => {
    expect(mentionSubtypeLabel({ type: 'PLACE', relationship: null })).toBe('Place');
    expect(mentionSubtypeLabel({ type: 'person', relationship: 'COWORKER' })).toBe('Coworker');
  });

  it('preserves an intentionally mixed-case relationship (only all-caps is normalized)', () => {
    expect(mentionSubtypeLabel({ type: 'person', relationship: 'Close Friend' })).toBe('Close Friend');
    expect(mentionSubtypeLabel({ type: 'person', relationship: 'ex-Partner' })).toBe('Ex-Partner');
  });

  it('falls back to "Person" when neither is present (title-cased for consistency)', () => {
    expect(mentionSubtypeLabel({})).toBe('Person');
    expect(mentionSubtypeLabel({ type: '  ' })).toBe('Person');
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
