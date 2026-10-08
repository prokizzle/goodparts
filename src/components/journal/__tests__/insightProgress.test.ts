import { insightEmptyCopy, insightProgress, type ProgressEntry } from '../insightProgress';
import { INSIGHT_ELIGIBILITY } from '../../../data/insight-eligibility';

/** An enriched take created at noon UTC on `day` ("YYYY-MM-DD"). */
const take = (day: string, extra: Partial<ProgressEntry> = {}): ProgressEntry => ({
  status: 'enriched',
  source: 'take',
  createdAt: new Date(`${day}T12:00:00.000Z`),
  ...extra,
});

/** Six takes on three days, Sep 1 to Sep 8: exactly the bar on every axis. */
const AT_BAR = [
  take('2026-09-01'), take('2026-09-01'),
  take('2026-09-04'), take('2026-09-04'),
  take('2026-09-08'), take('2026-09-08'),
];

describe('INSIGHT_ELIGIBILITY', () => {
  it('is the worker cold-start bar', () => {
    expect(INSIGHT_ELIGIBILITY).toEqual({ minTakes: 6, minDistinctDays: 3, minSpanDays: 7 });
  });
});

describe('insightProgress', () => {
  it('is eligible exactly at 6 takes, 3 days and a 7-day span', () => {
    expect(insightProgress(AT_BAR, false)).toEqual({ kind: 'eligible' });
  });

  it('counts one take short of the bar', () => {
    expect(insightProgress(AT_BAR.slice(1), false)).toEqual({ kind: 'building', takes: 5, distinctDays: 3, spanDays: 7 });
  });

  it('needs a third distinct day', () => {
    const twoDays = ['2026-09-01', '2026-09-01', '2026-09-01', '2026-09-08', '2026-09-08', '2026-09-08'].map((d) => take(d));
    expect(insightProgress(twoDays, false)).toEqual({ kind: 'building', takes: 6, distinctDays: 2, spanDays: 7 });
  });

  it('needs the first and last day 7 days apart: 6 apart is short', () => {
    const shortSpan = AT_BAR.map((e, i) => (i >= 4 ? take('2026-09-07') : e));
    expect(insightProgress(shortSpan, false)).toEqual({ kind: 'building', takes: 6, distinctDays: 3, spanDays: 6 });
  });

  it('keys days by UTC date, not by 24-hour distance', () => {
    const entries = [
      take('2026-09-01', { createdAt: new Date('2026-09-01T23:59:00.000Z') }),
      take('2026-09-02', { createdAt: new Date('2026-09-02T00:01:00.000Z') }),
    ];
    expect(insightProgress(entries, false)).toEqual({ kind: 'building', takes: 2, distinctDays: 2, spanDays: 1 });
  });

  it('dates an entry by occurredAt before createdAt, as coalesce(occurred_at, created_at)', () => {
    const backdated = take('2026-09-08', { occurredAt: new Date('2026-08-01T12:00:00.000Z') });
    expect(insightProgress([take('2026-09-08'), backdated], false))
      .toEqual({ kind: 'building', takes: 2, distinctDays: 2, spanDays: 38 });
  });

  it('counts only enriched takes: imports and unfinished entries are left out', () => {
    const entries = [
      take('2026-09-01'),
      take('2026-09-02', { source: 'import' }),
      take('2026-09-03', { status: 'processing' }),
      take('2026-09-04', { status: 'failed' }),
    ];
    expect(insightProgress(entries, false)).toEqual({ kind: 'building', takes: 1, distinctDays: 1, spanDays: 0 });
  });

  it('starts from nothing with no entries', () => {
    expect(insightProgress([], false)).toEqual({ kind: 'building', takes: 0, distinctDays: 0, spanDays: 0 });
  });

  it('is unknown below the bar while older entries are still unloaded', () => {
    expect(insightProgress(AT_BAR.slice(1), true)).toEqual({ kind: 'unknown' });
  });

  it('is still eligible with unloaded pages: more entries can only add to each count', () => {
    expect(insightProgress(AT_BAR, true)).toEqual({ kind: 'eligible' });
  });

  it('is unknown when an enriched entry has no source to classify it by', () => {
    expect(insightProgress([take('2026-09-01', { source: undefined })], false)).toEqual({ kind: 'unknown' });
  });

  it('is unknown when an enriched take has no usable date', () => {
    expect(insightProgress([take('2026-09-01', { createdAt: undefined })], false)).toEqual({ kind: 'unknown' });
    expect(insightProgress([take('2026-09-01', { createdAt: new Date('nope') })], false)).toEqual({ kind: 'unknown' });
  });

  it('ignores an unfinished entry with no source', () => {
    expect(insightProgress([take('2026-09-01', { status: 'processing', source: undefined })], false))
      .toEqual({ kind: 'building', takes: 0, distinctDays: 0, spanDays: 0 });
  });
});

describe('insightEmptyCopy', () => {
  const BUILDING = 'Patterns show up once you’ve journaled on a few different days.';

  it('counts progress toward each bar not yet met, span included', () => {
    expect(insightEmptyCopy({ kind: 'building', takes: 4, distinctDays: 2, spanDays: 3 })).toEqual({
      text: BUILDING,
      detail: '4 of 6 entries · 2 of 3 days · 3 of 7 days spanned',
    });
  });

  it('drops the span once it is met', () => {
    expect(insightEmptyCopy({ kind: 'building', takes: 4, distinctDays: 2, spanDays: 7 })).toEqual({
      text: BUILDING,
      detail: '4 of 6 entries · 2 of 3 days',
    });
  });

  it('caps a met count at its bar rather than overshooting it', () => {
    expect(insightEmptyCopy({ kind: 'building', takes: 9, distinctDays: 5, spanDays: 2 })).toEqual({
      text: BUILDING,
      detail: '6 of 6 entries · 3 of 3 days · 2 of 7 days spanned',
    });
  });

  it('says it is looking once the account is eligible', () => {
    expect(insightEmptyCopy({ kind: 'eligible' })).toEqual({
      text: 'Looking for patterns across your entries. Nothing stands out yet.',
    });
  });

  it('makes no claim about how far along the account is when progress is unknown', () => {
    // 'unknown' covers accounts that may already be past the bar, so it must not say they have
    // not journaled enough, nor show counts that older, unloaded entries could change.
    expect(insightEmptyCopy({ kind: 'unknown' })).toEqual({
      text: 'Patterns show up as your entries build up across different days.',
    });
  });
});
