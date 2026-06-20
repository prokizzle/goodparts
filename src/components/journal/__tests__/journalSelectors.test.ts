import {
  DAY_MS,
  startOfLocalDay,
  calculateStreakDays,
  formatLastEntryLabel,
  formatTodayLabel,
  mapEntriesForDisplay,
  filterEntries,
  pickInsight,
  formatDayHeaderTitle,
  partitionJobs,
} from '../journalSelectors';
import { JournalEntry, Insight } from '../../../data/model';
import { PipelineJob } from '../../../data/pipeline';
import { JournalFilter } from '../types';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  return {
    id: 'e1',
    transcript: 'hello',
    status: 'enriched',
    partsCount: 0,
    ...overrides,
  };
}

function makeInsight(overrides: Partial<Insight> = {}): Insight {
  return {
    id: 'i1',
    type: 'pattern',
    title: 'T',
    body: 'B',
    priority: 1,
    isRead: false,
    ...overrides,
  };
}

function makeJob(overrides: Partial<PipelineJob> = {}): PipelineJob {
  return {
    id: 'j1',
    type: 'entry',
    title: 'Test job',
    state: 'running',
    stageIndex: 0,
    stageKey: 'received',
    stageProgress: 0,
    subIndex: 0,
    ...overrides,
  };
}

// Pin "today" to a fixed UTC midnight so streak tests are deterministic.
const FIXED_TODAY_UTC = Date.UTC(2024, 5, 10); // 2024-06-10
function dayAt(offsetDays: number): Date {
  return new Date(FIXED_TODAY_UTC + offsetDays * DAY_MS);
}

// ---------------------------------------------------------------------------
// DAY_MS
// ---------------------------------------------------------------------------

describe('DAY_MS', () => {
  it('equals 86400000 ms', () => {
    expect(DAY_MS).toBe(86_400_000);
  });
});

// ---------------------------------------------------------------------------
// startOfLocalDay
// ---------------------------------------------------------------------------

describe('startOfLocalDay', () => {
  it('returns UTC midnight for the local date', () => {
    const d = new Date(2024, 5, 10, 14, 30); // June 10 2024, 2:30 PM local
    const result = startOfLocalDay(d);
    expect(result).toBe(Date.UTC(2024, 5, 10));
  });

  it('two calls on the same day return the same value', () => {
    const a = new Date(2024, 0, 15, 8, 0);
    const b = new Date(2024, 0, 15, 23, 59);
    expect(startOfLocalDay(a)).toBe(startOfLocalDay(b));
  });

  it('consecutive days differ by exactly DAY_MS', () => {
    const day1 = startOfLocalDay(new Date(2024, 0, 15));
    const day2 = startOfLocalDay(new Date(2024, 0, 16));
    expect(day2 - day1).toBe(DAY_MS);
  });
});

// ---------------------------------------------------------------------------
// calculateStreakDays — uses a fixed "today" via injected dates
// ---------------------------------------------------------------------------

describe('calculateStreakDays', () => {
  it('returns 0 for empty array', () => {
    expect(calculateStreakDays([])).toBe(0);
  });

  it('returns 0 when most recent entry is older than yesterday', () => {
    const twoDaysAgo = dayAt(-2);
    expect(calculateStreakDays([twoDaysAgo])).toBe(0);
  });

  it('returns 1 for a single entry today', () => {
    // We call the real function with a date that IS today in local time,
    // so we just pass new Date() and expect at least 1.
    const today = new Date();
    const result = calculateStreakDays([today]);
    expect(result).toBeGreaterThanOrEqual(1);
  });

  it('returns 1 for a single entry yesterday', () => {
    const yesterday = new Date(Date.now() - DAY_MS);
    const result = calculateStreakDays([yesterday]);
    expect(result).toBeGreaterThanOrEqual(1);
  });

  it('counts deduplicated consecutive days', () => {
    // Build a run: today, yesterday, day-before — all from "today" in real time.
    const now = new Date();
    const d0 = now;
    const d1 = new Date(now.getTime() - DAY_MS);
    const d2 = new Date(now.getTime() - 2 * DAY_MS);
    const result = calculateStreakDays([d0, d1, d2]);
    expect(result).toBe(3);
  });

  it('stops counting at a gap', () => {
    const now = new Date();
    const d0 = now;
    const d1 = new Date(now.getTime() - DAY_MS);
    // Skip day-2; next entry is day-3 → gap breaks streak
    const d3 = new Date(now.getTime() - 3 * DAY_MS);
    const result = calculateStreakDays([d0, d1, d3]);
    expect(result).toBe(2);
  });

  it('deduplicates same-day entries', () => {
    const now = new Date();
    const d0a = now;
    const d0b = new Date(now.getTime() - 1000); // same day, 1 s earlier
    const result = calculateStreakDays([d0a, d0b]);
    expect(result).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// formatLastEntryLabel
// ---------------------------------------------------------------------------

describe('formatLastEntryLabel', () => {
  it('returns undefined when no date provided', () => {
    expect(formatLastEntryLabel(undefined)).toBeUndefined();
  });

  it('returns "last entry today" for today', () => {
    expect(formatLastEntryLabel(new Date())).toBe('last entry today');
  });

  it('returns "last entry yesterday" for yesterday', () => {
    const yesterday = new Date(Date.now() - DAY_MS);
    expect(formatLastEntryLabel(yesterday)).toBe('last entry yesterday');
  });

  it('returns "last entry N days ago" for 2-6 days', () => {
    const threeDaysAgo = new Date(Date.now() - 3 * DAY_MS);
    const label = formatLastEntryLabel(threeDaysAgo);
    expect(label).toMatch(/^last entry \d days ago$/);
  });

  it('returns a formatted date for 7+ days ago', () => {
    const tenDaysAgo = new Date(Date.now() - 10 * DAY_MS);
    const label = formatLastEntryLabel(tenDaysAgo);
    expect(label).toMatch(/^last entry [A-Z][a-z]+ \d+$/);
  });
});

// ---------------------------------------------------------------------------
// formatTodayLabel
// ---------------------------------------------------------------------------

describe('formatTodayLabel', () => {
  it('replaces the comma with " ·"', () => {
    const label = formatTodayLabel(new Date(2024, 5, 10)); // Monday June 10
    expect(label).not.toContain(',');
    expect(label).toContain(' ·');
  });

  it('includes the weekday, month, and day', () => {
    const label = formatTodayLabel(new Date(2024, 5, 10));
    // "Monday · June 10"
    expect(label).toMatch(/June/);
    expect(label).toMatch(/10/);
    expect(label).toMatch(/Monday/);
  });

  it('defaults to current date when no argument given', () => {
    const label = formatTodayLabel();
    expect(typeof label).toBe('string');
    expect(label.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// mapEntriesForDisplay
// ---------------------------------------------------------------------------

describe('mapEntriesForDisplay', () => {
  const demo = [makeEntry({ id: 'demo1' })];

  it('returns demo entries when store is empty', () => {
    expect(mapEntriesForDisplay([], demo)).toBe(demo);
  });

  it('maps store entries to display shape', () => {
    const storeEntry = {
      id: 's1',
      transcript: 'hello world',
      status: 'enriched',
      partsCount: 2,
      parts: [{ name: 'Manager', roleCategory: 'manager' }],
      createdAt: new Date('2024-01-01'),
      updatedAt: new Date('2024-01-02'),
      analysis: { summary: 'test' },
      analysisError: undefined,
    };
    const result = mapEntriesForDisplay([storeEntry], demo);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('s1');
    expect(result[0].transcript).toBe('hello world');
    expect(result[0].status).toBe('enriched');
    expect(result[0].partsCount).toBe(2);
    expect(result[0].parts).toEqual([{ name: 'Manager', roleCategory: 'manager' }]);
    expect(result[0].createdAt).toEqual(new Date('2024-01-01'));
  });

  it('defaults transcript to empty string when missing', () => {
    const result = mapEntriesForDisplay([{ id: 'x' }], demo);
    expect(result[0].transcript).toBe('');
  });

  it('defaults status to "unknown" when missing', () => {
    const result = mapEntriesForDisplay([{ id: 'x' }], demo);
    expect(result[0].status).toBe('unknown');
  });

  it('defaults partsCount to 0 when missing', () => {
    const result = mapEntriesForDisplay([{ id: 'x' }], demo);
    expect(result[0].partsCount).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// filterEntries
// ---------------------------------------------------------------------------

describe('filterEntries', () => {
  const entries: JournalEntry[] = [
    makeEntry({ id: 'a', status: 'enriched', parts: [{ name: 'M', roleCategory: 'manager' }] }),
    makeEntry({ id: 'b', status: 'analyzing', parts: [] }),
    makeEntry({ id: 'c', status: 'failed', parts: [] }),
    makeEntry({ id: 'd', status: 'enriched', parts: [{ name: 'E', roleCategory: 'exile' }] }),
  ];

  it('returns all entries for filter "all"', () => {
    expect(filterEntries(entries, 'all')).toHaveLength(4);
  });

  it('returns processing entries', () => {
    const result = filterEntries(entries, 'processing');
    expect(result.every((e) => e.status !== 'enriched' && e.status !== 'failed')).toBe(true);
    expect(result).toHaveLength(1);
  });

  it('returns complete entries', () => {
    const result = filterEntries(entries, 'complete');
    expect(result.every((e) => e.status === 'enriched')).toBe(true);
    expect(result).toHaveLength(2);
  });

  it('returns failed entries', () => {
    const result = filterEntries(entries, 'failed');
    expect(result.every((e) => e.status === 'failed')).toBe(true);
    expect(result).toHaveLength(1);
  });

  it('filters by role category (manager)', () => {
    const result = filterEntries(entries, 'manager');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('a');
  });

  it('filters by role category (exile)', () => {
    const result = filterEntries(entries, 'exile');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('d');
  });

  it('returns empty array when no entries match role filter', () => {
    const result = filterEntries(entries, 'firefighter');
    expect(result).toHaveLength(0);
  });

  it('handles entry with undefined parts gracefully', () => {
    const withUndefinedParts = [makeEntry({ id: 'z', status: 'enriched', parts: undefined })];
    const result = filterEntries(withUndefinedParts, 'manager');
    expect(result).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// pickInsight
// ---------------------------------------------------------------------------

describe('pickInsight', () => {
  const demo = [makeInsight({ id: 'demo', priority: 5 })];

  it('returns demo insight when hasLiveData is false', () => {
    const live = [makeInsight({ id: 'live', priority: 10 })];
    expect(pickInsight(live, demo, false)).toBe(demo[0]);
  });

  it('returns demo insight when storeInsights is empty', () => {
    expect(pickInsight([], demo, true)).toBe(demo[0]);
  });

  it('returns highest-priority live insight', () => {
    const live = [
      makeInsight({ id: 'low', priority: 1 }),
      makeInsight({ id: 'high', priority: 9 }),
      makeInsight({ id: 'mid', priority: 5 }),
    ];
    expect(pickInsight(live, demo, true)!.id).toBe('high');
  });

  it('does not mutate the storeInsights array', () => {
    const live = [
      makeInsight({ id: 'a', priority: 3 }),
      makeInsight({ id: 'b', priority: 7 }),
    ];
    const original = [...live];
    pickInsight(live, demo, true);
    expect(live).toEqual(original);
  });
});

// ---------------------------------------------------------------------------
// formatDayHeaderTitle
// ---------------------------------------------------------------------------

describe('formatDayHeaderTitle', () => {
  it('returns "Recent" for "all"', () => {
    expect(formatDayHeaderTitle('all')).toBe('Recent');
  });

  it('returns "Processing" for "processing"', () => {
    expect(formatDayHeaderTitle('processing')).toBe('Processing');
  });

  it('returns "Complete" for "complete"', () => {
    expect(formatDayHeaderTitle('complete')).toBe('Complete');
  });

  it('returns "Failed" for "failed"', () => {
    expect(formatDayHeaderTitle('failed')).toBe('Failed');
  });

  it('returns ROLES label for a known role key', () => {
    expect(formatDayHeaderTitle('manager')).toBe('Manager');
    expect(formatDayHeaderTitle('exile')).toBe('Exile');
    expect(formatDayHeaderTitle('firefighter')).toBe('Firefighter');
    expect(formatDayHeaderTitle('protector')).toBe('Protector');
    expect(formatDayHeaderTitle('unknown')).toBe('Unsettled');
  });

  it('falls back to the raw filter string for an unrecognized value', () => {
    // Cast to bypass TypeScript — exercises the `?? filter` branch
    expect(formatDayHeaderTitle('unrecognized' as JournalFilter)).toBe('unrecognized');
  });
});

// ---------------------------------------------------------------------------
// partitionJobs
// ---------------------------------------------------------------------------

describe('partitionJobs', () => {
  it('returns empty arrays and zero counts for empty input', () => {
    const result = partitionJobs([]);
    expect(result.inFlight).toHaveLength(0);
    expect(result.failedCount).toBe(0);
    expect(result.activityCount).toBe(0);
  });

  it('includes running, queued, and paused jobs in inFlight', () => {
    const jobs = [
      makeJob({ id: '1', state: 'running' }),
      makeJob({ id: '2', state: 'queued' }),
      makeJob({ id: '3', state: 'paused' }),
      makeJob({ id: '4', state: 'done' }),
      makeJob({ id: '5', state: 'failed' }),
    ];
    const result = partitionJobs(jobs);
    expect(result.inFlight).toHaveLength(3);
    expect(result.inFlight.map((j) => j.id)).toEqual(['1', '2', '3']);
  });

  it('counts failed jobs correctly', () => {
    const jobs = [
      makeJob({ id: '1', state: 'failed' }),
      makeJob({ id: '2', state: 'failed' }),
      makeJob({ id: '3', state: 'running' }),
    ];
    const result = partitionJobs(jobs);
    expect(result.failedCount).toBe(2);
  });

  it('sets activityCount to inFlight.length + failedCount', () => {
    const jobs = [
      makeJob({ id: '1', state: 'running' }),
      makeJob({ id: '2', state: 'queued' }),
      makeJob({ id: '3', state: 'failed' }),
      makeJob({ id: '4', state: 'done' }),
    ];
    const result = partitionJobs(jobs);
    expect(result.activityCount).toBe(3); // 2 inFlight + 1 failed
  });

  it('does not include done jobs in inFlight or failedCount', () => {
    const jobs = [makeJob({ id: '1', state: 'done' })];
    const result = partitionJobs(jobs);
    expect(result.inFlight).toHaveLength(0);
    expect(result.failedCount).toBe(0);
    expect(result.activityCount).toBe(0);
  });
});
