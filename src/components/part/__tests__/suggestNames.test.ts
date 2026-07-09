import { canSuggestNames, dedupeSuggestions } from '../suggestNames';

describe('canSuggestNames', () => {
  it('needs at least one entry to ground a suggestion', () => {
    expect(canSuggestNames(1)).toBe(true);
    expect(canSuggestNames(9)).toBe(true);
  });

  it('is false for zero, negative, null, or undefined entry counts', () => {
    expect(canSuggestNames(0)).toBe(false);
    expect(canSuggestNames(-2)).toBe(false);
    expect(canSuggestNames(null)).toBe(false);
    expect(canSuggestNames(undefined)).toBe(false);
  });
});

describe('dedupeSuggestions', () => {
  it('keeps distinct, non-blank names and trims them', () => {
    expect(
      dedupeSuggestions([{ name: '  The Critic  ' }, { name: 'The Guardian' }], 'Part 1'),
    ).toEqual([{ name: 'The Critic' }, { name: 'The Guardian' }]);
  });

  it('drops the current name (case-insensitive, trimmed)', () => {
    expect(dedupeSuggestions([{ name: 'manager' }, { name: 'The Critic' }], 'Manager')).toEqual([
      { name: 'The Critic' },
    ]);
  });

  it('drops case-insensitive duplicates, keeping the first', () => {
    expect(
      dedupeSuggestions([{ name: 'The Critic' }, { name: 'the critic' }], 'Part 1'),
    ).toEqual([{ name: 'The Critic' }]);
  });

  it('drops blank names', () => {
    expect(dedupeSuggestions([{ name: '   ' }, { name: 'The Critic' }], 'Part 1')).toEqual([
      { name: 'The Critic' },
    ]);
  });

  it('preserves confidence and reason on the kept suggestions', () => {
    expect(
      dedupeSuggestions([{ name: 'The Critic', confidence: 0.8, reason: 'harsh' }], 'Part 1'),
    ).toEqual([{ name: 'The Critic', confidence: 0.8, reason: 'harsh' }]);
  });

  it('returns an empty array when nothing survives', () => {
    expect(dedupeSuggestions([{ name: 'Part 1' }, { name: '' }], 'Part 1')).toEqual([]);
  });
});
