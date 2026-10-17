import {
  addMonthsClamped,
  agoAnniversary,
  agoQueryRanges,
  pickAgoEcho,
  writtenAt,
  type AgoCandidate,
} from '../agoEcho';

// Local wall-clock dates throughout: the matcher works in the device's calendar, not UTC.
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h);

const entry = (over: Partial<AgoCandidate> & { id: string }): AgoCandidate => ({
  status: 'enriched',
  createdAt: at(2025, 10, 16),
  title: 'Synthetic title',
  ...over,
});

describe('addMonthsClamped', () => {
  it('moves the month and keeps the day', () => {
    expect(addMonthsClamped(at(2025, 10, 16), 12)).toEqual({ y: 2026, m: 9, d: 16 });
    expect(addMonthsClamped(at(2026, 7, 16), 3)).toEqual({ y: 2026, m: 9, d: 16 });
    expect(addMonthsClamped(at(2026, 10, 16), -1)).toEqual({ y: 2026, m: 8, d: 16 });
  });

  it('clamps to the last day of a shorter month, leap years included', () => {
    expect(addMonthsClamped(at(2026, 1, 31), 1)).toEqual({ y: 2026, m: 1, d: 28 });
    expect(addMonthsClamped(at(2024, 2, 29), 12)).toEqual({ y: 2025, m: 1, d: 28 });
    expect(addMonthsClamped(at(2027, 12, 31), 2)).toEqual({ y: 2028, m: 1, d: 29 });
  });
});

describe('agoAnniversary', () => {
  const today = at(2026, 10, 16, 9);

  it('matches each span on the day', () => {
    expect(agoAnniversary(at(2025, 10, 16, 23), today)).toEqual({ span: 'year', daysSince: 0 });
    expect(agoAnniversary(at(2026, 7, 16), today)).toEqual({ span: 'threeMonths', daysSince: 0 });
    expect(agoAnniversary(at(2026, 9, 16, 0), today)).toEqual({ span: 'month', daysSince: 0 });
  });

  it('matches an anniversary earlier this week, up to six days back', () => {
    expect(agoAnniversary(at(2025, 10, 10), today)).toEqual({ span: 'year', daysSince: 6 });
    expect(agoAnniversary(at(2025, 10, 9), today)).toBeNull();
  });

  it('never matches an anniversary still to come', () => {
    expect(agoAnniversary(at(2025, 10, 17), today)).toBeNull();
  });

  it('matches the clamped day of a month-end entry', () => {
    expect(agoAnniversary(at(2026, 1, 31), at(2026, 2, 28))).toEqual({ span: 'month', daysSince: 0 });
  });

  it('ignores spans that are not anniversaries', () => {
    expect(agoAnniversary(at(2026, 8, 16), today)).toBeNull(); // two months
    expect(agoAnniversary(at(2024, 10, 16), today)).toBeNull(); // two years
  });
});

describe('writtenAt', () => {
  it('dates an import by when it was written, and a take by when it was recorded', () => {
    expect(writtenAt(entry({ id: 'i', source: 'import', occurredAt: at(2025, 1, 2), createdAt: at(2026, 10, 1) })))
      .toEqual(at(2025, 1, 2));
    expect(writtenAt(entry({ id: 't', source: 'take', occurredAt: at(2025, 1, 2), createdAt: at(2026, 10, 1) })))
      .toEqual(at(2026, 10, 1));
    expect(writtenAt(entry({ id: 'n', source: 'import', occurredAt: undefined, createdAt: at(2026, 10, 1) })))
      .toEqual(at(2026, 10, 1));
    expect(writtenAt({ id: 'x', status: 'enriched' })).toBeNull();
  });
});

describe('pickAgoEcho', () => {
  const today = at(2026, 10, 16, 9);

  it('picks nothing when no entry has an anniversary', () => {
    expect(pickAgoEcho([entry({ id: 'a', createdAt: at(2026, 8, 3) })], today)).toBeNull();
    expect(pickAgoEcho([], today)).toBeNull();
  });

  it('names the entry and its first detected part', () => {
    const echo = pickAgoEcho([entry({ id: 'a', createdAt: at(2025, 10, 16), parts: [{ name: 'the driver' }, { name: 'the critic' }] })], today);
    expect(echo).toEqual({ entryId: 'a', span: 'year', onTheDay: true, label: 'Synthetic title', partName: 'The driver' });
  });

  it('falls back from title to summary to a fixed label', () => {
    const fromSummary = pickAgoEcho([entry({ id: 'a', title: ' ', analysis: { summary: 'A walk by the water.' } })], today);
    expect(fromSummary?.label).toBe('A walk by the water.');
    const untitled = pickAgoEcho([entry({ id: 'a', title: undefined })], today);
    expect(untitled?.label).toBe('Untitled entry');
    expect(untitled?.partName).toBeNull();
  });

  it('skips unfinished, failed and deleting entries', () => {
    expect(pickAgoEcho([
      entry({ id: 'p', status: 'processing' }),
      entry({ id: 'f', status: 'failed' }),
      entry({ id: 'd', deletingAt: at(2026, 10, 15) }),
    ], today)).toBeNull();
  });

  it('prefers today over earlier this week, then the longer span, then the later entry', () => {
    const week = entry({ id: 'week', createdAt: at(2025, 10, 12) });
    const monthToday = entry({ id: 'month', createdAt: at(2026, 9, 16) });
    const yearToday = entry({ id: 'year', createdAt: at(2025, 10, 16, 8) });
    const yearTodayLater = entry({ id: 'yearLater', createdAt: at(2025, 10, 16, 20) });
    expect(pickAgoEcho([week, monthToday], today)?.entryId).toBe('month');
    expect(pickAgoEcho([week, monthToday, yearToday], today)?.entryId).toBe('year');
    expect(pickAgoEcho([yearToday, yearTodayLater], today)?.entryId).toBe('yearLater');
    expect(pickAgoEcho([week], today)).toMatchObject({ entryId: 'week', onTheDay: false });
    // The same order whichever comes first in the read.
    expect(pickAgoEcho([monthToday, week], today)?.entryId).toBe('month');
    expect(pickAgoEcho([yearToday, monthToday], today)?.entryId).toBe('year');
    expect(pickAgoEcho([yearTodayLater, yearToday], today)?.entryId).toBe('yearLater');
  });

  it('skips an entry with no date', () => {
    expect(pickAgoEcho([{ id: 'undated', status: 'enriched' }], today)).toBeNull();
  });
});

describe('agoQueryRanges', () => {
  it('covers every day each span could match, with a margin for month-end clamping', () => {
    const today = at(2026, 3, 1, 9);
    const ranges = agoQueryRanges(today);
    expect(ranges).toHaveLength(3);
    // Every matching day of the past three years falls inside one of the ranges.
    for (let t = at(2023, 1, 1).getTime(); t < today.getTime(); t += 86_400_000) {
      const written = new Date(t);
      if (agoAnniversary(written, today) === null) continue;
      expect(ranges.some((r) => written >= r.from && written < r.to)).toBe(true);
    }
  });

  it('starts and ends each range at a local midnight', () => {
    for (const { from, to } of agoQueryRanges(at(2026, 10, 16, 9))) {
      expect([from.getHours(), from.getMinutes(), to.getHours(), to.getMinutes()]).toEqual([0, 0, 0, 0]);
      expect(to > from).toBe(true);
    }
  });
});
