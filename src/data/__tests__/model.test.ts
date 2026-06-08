import { JournalEntry, Part, Mention, Insight, PARTS, ENTRIES, MENTIONS, INSIGHTS } from '../model';

describe('PARTS', () => {
  it('has 5 demo parts', () => {
    expect(PARTS).toHaveLength(5);
  });

  it('every part has required fields', () => {
    for (const part of PARTS) {
      expect(part.id).toBeTruthy();
      expect(part.name).toBeTruthy();
      expect(part.roleCategory).toBeTruthy();
      expect(typeof part.frequency).toBe('number');
      expect(part.color).toBeTruthy();
    }
  });
});

describe('ENTRIES', () => {
  it('has 5 demo entries', () => {
    expect(ENTRIES).toHaveLength(5);
  });

  it('includes entries with various statuses', () => {
    const statuses = ENTRIES.map((e) => e.status);
    expect(statuses).toContain('enriched');
    expect(statuses).toContain('analyzing');
    expect(statuses).toContain('failed');
  });
});

describe('MENTIONS', () => {
  it('has 3 demo mentions', () => {
    expect(MENTIONS).toHaveLength(3);
  });
});

describe('INSIGHTS', () => {
  it('has 4 demo insights', () => {
    expect(INSIGHTS).toHaveLength(4);
  });
});
