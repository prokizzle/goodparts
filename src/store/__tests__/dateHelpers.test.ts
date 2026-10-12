import { sortByCreatedAtDesc } from '../dateHelpers';

describe('sortByCreatedAtDesc', () => {
  it('sorts newer first', () => {
    const newer = { createdAt: new Date('2026-06-03T12:00:00Z') };
    const older = { createdAt: new Date('2026-06-01T00:00:00Z') };
    expect(sortByCreatedAtDesc(newer, older)).toBeLessThan(0);
    expect(sortByCreatedAtDesc(older, newer)).toBeGreaterThan(0);
  });

  it('returns 0 for same createdAt', () => {
    const a = { createdAt: new Date('2026-06-03T12:00:00Z') };
    const b = { createdAt: new Date('2026-06-03T12:00:00Z') };
    expect(sortByCreatedAtDesc(a, b)).toBe(0);
  });

  it('falls back to 0 for missing createdAt', () => {
    const a = { createdAt: new Date('2026-06-03T12:00:00Z') };
    const b = {};
    expect(sortByCreatedAtDesc(a, b)).toBeLessThan(0); // a is newer than epoch
    expect(sortByCreatedAtDesc(b, a)).toBeGreaterThan(0);
  });
});
