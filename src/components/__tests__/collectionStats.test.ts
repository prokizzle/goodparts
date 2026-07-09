import { partsStats, mentionsStats } from '../collectionStats';

describe('partsStats', () => {
  it('summarizes count, total entries, and distinct roles', () => {
    const parts = [
      { roleCategory: 'manager', frequency: 3 },
      { roleCategory: 'manager', frequency: 2 },
      { roleCategory: 'exile', frequency: 5 },
    ];
    expect(partsStats(parts)).toEqual([
      { value: '3', label: 'parts' },
      { value: '10', label: 'entries' },
      { value: '2', label: 'roles' },
    ]);
  });

  it('uses singular labels when a count is exactly one', () => {
    expect(partsStats([{ roleCategory: 'manager', frequency: 1 }])).toEqual([
      { value: '1', label: 'part' },
      { value: '1', label: 'entry' },
      { value: '1', label: 'role' },
    ]);
  });

  it('returns zeros for an empty collection without breaking', () => {
    expect(partsStats([])).toEqual([
      { value: '0', label: 'parts' },
      { value: '0', label: 'entries' },
      { value: '0', label: 'roles' },
    ]);
  });

  it('tolerates missing frequency and blank role categories', () => {
    const parts = [
      { roleCategory: '', frequency: undefined },
      { roleCategory: 'manager' },
    ];
    expect(partsStats(parts)).toEqual([
      { value: '2', label: 'parts' },
      { value: '0', label: 'entries' },
      { value: '1', label: 'role' },
    ]);
  });
});

describe('mentionsStats', () => {
  it('summarizes count, total entries, and distinct types', () => {
    const mentions = [
      { type: 'person', frequency: 4 },
      { type: 'place', frequency: 1 },
      { type: 'person', frequency: 2 },
    ];
    expect(mentionsStats(mentions)).toEqual([
      { value: '3', label: 'mentions' },
      { value: '7', label: 'entries' },
      { value: '2', label: 'types' },
    ]);
  });

  it('uses singular labels when a count is exactly one', () => {
    expect(mentionsStats([{ type: 'person', frequency: 1 }])).toEqual([
      { value: '1', label: 'mention' },
      { value: '1', label: 'entry' },
      { value: '1', label: 'type' },
    ]);
  });

  it('returns zeros for an empty collection without breaking', () => {
    expect(mentionsStats([])).toEqual([
      { value: '0', label: 'mentions' },
      { value: '0', label: 'entries' },
      { value: '0', label: 'types' },
    ]);
  });

  it('tolerates missing frequency and type', () => {
    expect(mentionsStats([{ frequency: undefined }, { type: 'person' }])).toEqual([
      { value: '2', label: 'mentions' },
      { value: '0', label: 'entries' },
      { value: '1', label: 'type' },
    ]);
  });
});
