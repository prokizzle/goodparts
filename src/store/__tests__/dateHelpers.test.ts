import { dateFromTimestamp, sortByCreatedAtDesc } from '../dateHelpers';

describe('dateFromTimestamp', () => {
  it('returns undefined for falsy values', () => {
    expect(dateFromTimestamp(null)).toBeUndefined();
    expect(dateFromTimestamp(undefined)).toBeUndefined();
    expect(dateFromTimestamp(0)).toBeUndefined();
    expect(dateFromTimestamp('')).toBeUndefined();
    expect(dateFromTimestamp(false)).toBeUndefined();
  });

  it('returns the Date as-is when already a Date', () => {
    const d = new Date('2026-06-03T12:00:00Z');
    expect(dateFromTimestamp(d)).toBe(d);
  });

  it('calls toDate() for Firestore Timestamp-like objects', () => {
    const expected = new Date('2026-06-03T12:00:00Z');
    const ts = { toDate: () => expected, seconds: 1000, nanoseconds: 0 };
    expect(dateFromTimestamp(ts)).toBe(expected);
  });

  it('uses seconds field for plain objects with a numeric seconds', () => {
    const result = dateFromTimestamp({ seconds: 1717444800 }); // 2026-06-03T20:00:00Z
    expect(result).toBeInstanceOf(Date);
    expect(result!.getTime()).toBe(1717444800 * 1000);
  });

  it('returns undefined for objects without recognised shape', () => {
    expect(dateFromTimestamp({ foo: 'bar' })).toBeUndefined();
    expect(dateFromTimestamp({})).toBeUndefined();
  });
});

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

  it('handles Firestore Timestamp shapes', () => {
    const newer = { createdAt: { seconds: 1717444800 } };
    const older = { createdAt: { seconds: 1717358400 } };
    expect(sortByCreatedAtDesc(newer, older)).toBeLessThan(0);
  });

  it('falls back to 0 for missing createdAt', () => {
    const a = { createdAt: new Date('2026-06-03T12:00:00Z') };
    const b = {};
    expect(sortByCreatedAtDesc(a, b)).toBeLessThan(0); // a is newer than epoch
    expect(sortByCreatedAtDesc(b, a)).toBeGreaterThan(0);
  });
});
