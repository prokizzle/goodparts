import { partMonthSummary, PART_MONTH_SUMMARY_COPY, type StanceAppearance } from '../partMonthSummary';

// Mid-month at local noon, so no time zone moves a date into the next or previous month.
const at = (month: string, day = 15): string => `${month}-${String(day).padStart(2, '0')}T12:00:00`;
/** part detail's load limit (APPEARANCE_CAP). */
const CAP = 100;
const summarize = (appearances: StanceAppearance[]) => partMonthSummary(appearances, CAP);

// Each call is its own entry unless an id is given.
let nextEntry = 0;
const lived = (month: string, stance: string | null, day?: number, entryId = `e${nextEntry++}`): StanceAppearance => ({
  entryId,
  createdAt: at(month, day),
  stance,
});

/** Five stances over three months: just over the gate. */
const OVER_THE_GATE: StanceAppearance[] = [
  lived('2026-08', 'blended'),
  lived('2026-09', 'observing'),
  lived('2026-08', 'blended', 20),
  lived('2026-10', 'curious'),
  lived('2026-10', 'compassionate', 20),
];

describe('partMonthSummary (GOO-603)', () => {
  it('names the copy Nick approved', () => {
    expect(PART_MONTH_SUMMARY_COPY.title).toBe('How this part has been');
  });

  it('says earlier and lately as words, distinct and in the order they first came', () => {
    expect(summarize(OVER_THE_GATE)).toEqual({
      earlier: { label: 'Earlier (Aug–Sep)', stances: 'blended, observing' },
      lately: { label: 'Lately (Oct)', stances: 'curious, compassionate' },
    });
  });

  it('says "as before" when lately holds exactly the stances earlier did', () => {
    const summary = summarize([
      lived('2026-08', 'observing'),
      lived('2026-09', 'observing'),
      lived('2026-09', 'observing', 20),
      lived('2026-10', 'observing'),
      lived('2026-10', 'observing', 20),
    ]);
    expect(summary?.lately.stances).toBe('observing, as before');
    expect(summary?.earlier).toEqual({ label: 'Earlier (Aug–Sep)', stances: 'observing' });
  });

  it('lists lately plainly when it holds fewer stances than earlier', () => {
    const summary = summarize([...OVER_THE_GATE.slice(0, 3), lived('2026-10', 'observing'), lived('2026-10', 'observing', 22)]);
    expect(summary?.lately.stances).toBe('observing');
  });

  it('names one earlier month on its own', () => {
    const summary = summarize([
      lived('2026-08', 'blended'),
      lived('2026-08', 'critical', 20),
      lived('2026-09', null),
      lived('2026-10', 'curious'),
      lived('2026-10', 'curious', 18),
      lived('2026-10', 'curious', 22),
    ]);
    expect(summary?.earlier).toEqual({ label: 'Earlier (Aug)', stances: 'blended, critical' });
  });

  it('adds the year when the summary crosses one', () => {
    const summary = summarize([
      lived('2025-11', 'critical'),
      lived('2025-12', 'blended'),
      lived('2025-12', 'blended', 20),
      lived('2026-01', 'curious'),
      lived('2026-01', 'curious', 20),
    ]);
    expect(summary).toEqual({
      earlier: { label: 'Earlier (Nov 2025–Dec 2025)', stances: 'critical, blended' },
      lately: { label: 'Lately (Jan 2026)', stances: 'curious' },
    });
  });

  it('dates an import by when it was written, and leaves an undated one out', () => {
    const imported: StanceAppearance = { entryId: 'imp-1', createdAt: at('2026-10'), occurredAt: at('2026-07'), source: 'import', stance: 'critical' };
    const undated: StanceAppearance = { entryId: 'imp-2', createdAt: at('2026-10'), source: 'import', stance: 'curious' };
    const summary = summarize([imported, undated, ...OVER_THE_GATE]);
    expect(summary?.earlier).toEqual({ label: 'Earlier (Jul–Sep)', stances: 'critical, blended, observing' });
    expect(summary?.lately.stances).toBe('curious, compassionate');
  });

  it('counts a re-analysed entry once, in its own month, not the month of the later analysis', () => {
    // An August take re-analysed in October: two links, one entry. Without the dedupe it would make a
    // sixth stance and an October "lately" it never had.
    const reanalysed = [lived('2026-08', 'blended', 10, 'aug'), lived('2026-10', 'critical', 10, 'aug')];
    const summary = summarize([
      ...reanalysed,
      lived('2026-09', 'observing'),
      lived('2026-09', 'observing', 20),
      lived('2026-10', 'curious'),
      lived('2026-10', 'compassionate', 20),
    ]);
    expect(summary).toEqual({
      earlier: { label: 'Earlier (Aug–Sep)', stances: 'critical, observing' },
      lately: { label: 'Lately (Oct)', stances: 'curious, compassionate' },
    });
  });

  it('dates a take by its entry\'s created_at when the read carries it, even with the original link gone (goodparts-izw)', () => {
    // An August take re-analysed in October, whose August link the read did not keep: only the
    // October link is left. The entry's own created_at still puts it in August.
    const onlyTheLaterLink: StanceAppearance = { ...lived('2026-10', 'critical', 10, 'aug'), entryCreatedAt: at('2026-08', 10) };
    const summary = summarize([
      onlyTheLaterLink,
      lived('2026-09', 'observing'),
      lived('2026-09', 'observing', 20),
      lived('2026-10', 'curious'),
      lived('2026-10', 'compassionate', 20),
    ]);
    expect(summary).toEqual({
      earlier: { label: 'Earlier (Aug–Sep)', stances: 'critical, observing' },
      lately: { label: 'Lately (Oct)', stances: 'curious, compassionate' },
    });
  });

  it('keeps the latest analysis\'s stance when every link shares the entry\'s created_at, whatever the load order', () => {
    // The read hands links newest first. With one entry date on both, the October analysis must
    // still be the one whose stance counts.
    const entryCreatedAt = at('2026-08', 10);
    const summary = summarize([
      { ...lived('2026-10', 'critical', 10, 'aug'), entryCreatedAt },
      { ...lived('2026-08', 'blended', 10, 'aug'), entryCreatedAt },
      lived('2026-09', 'observing'),
      lived('2026-09', 'observing', 20),
      lived('2026-10', 'curious'),
      lived('2026-10', 'compassionate', 20),
    ]);
    expect(summary?.earlier).toEqual({ label: 'Earlier (Aug–Sep)', stances: 'critical, observing' });
  });

  it('keeps the latest analysis\'s stance for a re-analysed import too, whatever the load order', () => {
    // Both links of one import share its occurredAt, so only the links' own created_at can order them.
    const imported = (createdAt: string, stance: string): StanceAppearance => ({
      entryId: 'imp-1', createdAt, occurredAt: at('2026-07'), source: 'import', stance,
    });
    const summary = summarize([imported(at('2026-10', 20), 'critical'), imported(at('2026-10', 5), 'blended'), ...OVER_THE_GATE]);
    expect(summary?.earlier).toEqual({ label: 'Earlier (Jul–Sep)', stances: 'critical, blended, observing' });
  });

  it('falls back to the earliest link when the entry\'s created_at is absent or unreadable (an older worker)', () => {
    const summary = summarize([
      { ...lived('2026-10', 'critical', 10, 'aug'), entryCreatedAt: 'not a date' },
      lived('2026-08', 'blended'),
      lived('2026-09', 'observing'),
      lived('2026-10', 'curious'),
      lived('2026-10', 'compassionate', 20),
    ]);
    expect(summary?.earlier).toEqual({ label: 'Earlier (Aug–Sep)', stances: 'blended, observing' });
    expect(summary?.lately.stances).toBe('critical, curious, compassionate');
  });

  it('still dates an import by occurred_at, not by the entry\'s created_at (the day it was kept)', () => {
    const imported: StanceAppearance = {
      entryId: 'imp-1', createdAt: at('2026-10'), entryCreatedAt: at('2026-10'), occurredAt: at('2026-07'), source: 'import', stance: 'critical',
    };
    expect(summarize([imported, ...OVER_THE_GATE])?.earlier.label).toBe('Earlier (Jul–Sep)');
  });

  it('keeps the latest recognised stance of a re-analysed entry, and an unrecognised one never replaces it', () => {
    const summary = summarize([
      lived('2026-08', 'blended', 10, 'aug'),
      lived('2026-09', null, 10, 'aug'),
      lived('2026-08', 'blended', 20),
      lived('2026-09', 'observing'),
      lived('2026-10', 'curious'),
      lived('2026-10', 'compassionate', 20),
    ]);
    expect(summary?.earlier).toEqual({ label: 'Earlier (Aug–Sep)', stances: 'blended, observing' });
  });

  it('does not let one entry\'s links clear the gate on their own', () => {
    expect(summarize(['blended', 'critical', 'observing', 'curious', 'compassionate']
      .map((stance, i) => lived(`2026-0${6 + i}`, stance, 15, 'one-entry')))).toBeNull();
  });

  it('reads a server timestamp, microseconds and offset included (Hermes parses those as NaN)', () => {
    // As Postgres sends them: six fractional digits and an explicit offset, at noon UTC mid-month.
    const server = (month: string, day: number): string => `${month}-${String(day).padStart(2, '0')}T12:00:00.123456+00:00`;
    const summary = summarize(OVER_THE_GATE.map((a, i) => ({ ...a, createdAt: server((a.createdAt as string).slice(0, 7), 10 + i) })));
    expect(summary?.lately).toEqual({ label: 'Lately (Oct)', stances: 'curious, compassionate' });
  });

  describe('shows nothing', () => {
    it('at the load limit, where the read may have dropped an entry\'s original link (goodparts-izw)', () => {
      const atTheCap = [...OVER_THE_GATE, ...Array.from({ length: CAP - OVER_THE_GATE.length }, (_, i) => lived('2026-10', null, 1 + (i % 28)))];
      expect(atTheCap).toHaveLength(CAP);
      expect(partMonthSummary(atTheCap, CAP)).toBeNull();
      expect(partMonthSummary(atTheCap.slice(0, CAP - 1), CAP)).not.toBeNull();
    });

    it('below the stance bar', () => {
      expect(summarize(OVER_THE_GATE.slice(0, 4))).toBeNull();
    });

    it('below the month bar', () => {
      expect(summarize(OVER_THE_GATE.filter((a) => !a.createdAt?.startsWith('2026-09')).concat(lived('2026-10', 'curious', 25)))).toBeNull();
    });

    it('for stances it does not recognise, which count as none', () => {
      expect(summarize(OVER_THE_GATE.map((a) => ({ ...a, stance: 'Curious' })))).toBeNull();
    });

    it('when every stance falls in one month, however many months the part spans', () => {
      expect(summarize([
        lived('2026-08', null),
        lived('2026-09', null),
        ...['blended', 'critical', 'observing', 'curious', 'compassionate'].map((s, i) => lived('2026-10', s, 10 + i)),
      ])).toBeNull();
    });

    it('for appearances with no usable date', () => {
      expect(summarize(OVER_THE_GATE.map((a) => ({ ...a, createdAt: null })))).toBeNull();
      expect(summarize(OVER_THE_GATE.map((a) => ({ ...a, createdAt: 'not a date' })))).toBeNull();
    });
  });
});
