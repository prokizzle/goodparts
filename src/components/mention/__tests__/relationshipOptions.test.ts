import { RELATIONSHIP_OPTIONS, relationshipLabel } from '../relationshipOptions';

describe('relationshipOptions (GOO-457)', () => {
  it('quick options are lowercase, matching what detection writes', () => {
    for (const option of RELATIONSHIP_OPTIONS) {
      expect(option).toBe(option.toLowerCase());
    }
  });

  it('labels sentence-case for display', () => {
    expect(relationshipLabel('coworker')).toBe('Coworker');
    expect(relationshipLabel(' friend ')).toBe('Friend');
  });

  it('empty input labels as empty, not a crash', () => {
    expect(relationshipLabel('')).toBe('');
    expect(relationshipLabel('  ')).toBe('');
  });
});
