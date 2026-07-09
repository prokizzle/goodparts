import { mentionSubtypeLabel } from '../mentionLabel';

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
