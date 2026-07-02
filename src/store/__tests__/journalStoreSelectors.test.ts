import {
  selectRawEntries,
  selectRawInsights,
  selectEntryDates,
  selectStreakDays,
  selectLastEntryLabel,
  selectDisplayEntries,
  selectTopInsight,
  selectPartitionedJobs,
  selectGeneratedPrompts,
} from '../journalStoreSelectors';
import { PipelineJob } from '../../data/pipeline';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeState(
  entries: Array<{ id: string; transcript: string; status: string; createdAt?: Date }> = [],
  insights: Array<{ id: string; type: string; title: string; body: string; icon: string; accentColor: string; priority: number; isRead: boolean }> = [],
  parts: Array<{ id: string; name: string; roleCategory: string }> = [],
  mentions: Array<{ id: string; name: string }> = [],
) {
  return { entries, insights, parts, mentions } as Parameters<typeof selectRawEntries>[0];
}

function makeJob(state: PipelineJob['state']): PipelineJob {
  return {
    id: `j-${state}`,
    type: 'entry',
    title: 'Test',
    state,
    stageIndex: 0,
    subIndex: 0,
  } as PipelineJob;
}

function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

// ---------------------------------------------------------------------------
// Atomic selectors
// ---------------------------------------------------------------------------

it('selectRawEntries returns entries slice', () => {
  const state = makeState([{ id: 'e1', transcript: 't', status: 'enriched' }]);
  expect(selectRawEntries(state)).toBe(state.entries);
});

it('selectRawInsights returns insights slice', () => {
  const state = makeState([], [{ id: 'i1', type: 'x', title: 'T', body: 'B', icon: '★', accentColor: '#000', priority: 1, isRead: false }]);
  expect(selectRawInsights(state)).toBe(state.insights);
});

// ---------------------------------------------------------------------------
// selectEntryDates
// ---------------------------------------------------------------------------

it('selectEntryDates returns sorted Date values, oldest last', () => {
  const older = daysAgo(2);
  const newer = daysAgo(1);
  const state = makeState([
    { id: 'a', transcript: '', status: 'enriched', createdAt: older },
    { id: 'b', transcript: '', status: 'enriched', createdAt: newer },
  ]);
  const dates = selectEntryDates(state);
  expect(dates[0]).toEqual(newer);
  expect(dates[1]).toEqual(older);
});

it('selectEntryDates filters out non-Date createdAt values', () => {
  const state = makeState([
    { id: 'a', transcript: '', status: 'enriched' }, // no createdAt
    { id: 'b', transcript: '', status: 'enriched', createdAt: daysAgo(0) },
  ]);
  expect(selectEntryDates(state)).toHaveLength(1);
});

// ---------------------------------------------------------------------------
// selectStreakDays
// ---------------------------------------------------------------------------

it('selectStreakDays returns 0 with no entries', () => {
  expect(selectStreakDays(makeState())).toBe(0);
});

it('selectStreakDays counts consecutive days including today', () => {
  const state = makeState([
    { id: 'a', transcript: '', status: 'enriched', createdAt: daysAgo(0) },
    { id: 'b', transcript: '', status: 'enriched', createdAt: daysAgo(1) },
    { id: 'c', transcript: '', status: 'enriched', createdAt: daysAgo(2) },
  ]);
  expect(selectStreakDays(state)).toBe(3);
});

// ---------------------------------------------------------------------------
// selectLastEntryLabel
// ---------------------------------------------------------------------------

it('selectLastEntryLabel returns undefined with no entries', () => {
  expect(selectLastEntryLabel(makeState())).toBeUndefined();
});

it('selectLastEntryLabel returns "last entry today" for today entry', () => {
  const state = makeState([
    { id: 'a', transcript: '', status: 'enriched', createdAt: new Date() },
  ]);
  expect(selectLastEntryLabel(state)).toBe('last entry today');
});

// ---------------------------------------------------------------------------
// selectDisplayEntries
// ---------------------------------------------------------------------------

it('selectDisplayEntries returns an empty array when store is empty (no demo fallback)', () => {
  expect(selectDisplayEntries(makeState())).toEqual([]);
});

it('selectDisplayEntries maps store entries when present', () => {
  const state = makeState([{ id: 'live-1', transcript: 'hello', status: 'enriched' }]);
  const result = selectDisplayEntries(state);
  expect(result).toHaveLength(1);
  expect(result[0].id).toBe('live-1');
});

// ---------------------------------------------------------------------------
// selectTopInsight
// ---------------------------------------------------------------------------

it('selectTopInsight returns undefined when there are no insights (no demo fallback)', () => {
  expect(selectTopInsight(makeState())).toBeUndefined();
});

it('selectGeneratedPrompts weaves parts + mentions into a prompt library', () => {
  const state = makeState(
    [],
    [],
    [{ id: 'p1', name: 'the Critic', roleCategory: 'manager' }],
    [{ id: 'm1', name: 'Sam' }],
  );
  const prompts = selectGeneratedPrompts(state);
  expect(prompts.some((p) => p.text.includes('the Critic'))).toBe(true);
  expect(prompts.some((p) => p.text.includes('Sam'))).toBe(true);
});

it('selectGeneratedPrompts seeds from the onboarding profile when no parts/mentions exist', () => {
  const state = makeState([], [], [], []);
  const prompts = selectGeneratedPrompts(state, { firstPart: 'Inner Critic', focus: 'stress' });
  expect(prompts.some((p) => p.text.includes('Inner Critic'))).toBe(true);
});

it('selectGeneratedPrompts ignores the seed once a real part exists', () => {
  const state = makeState([], [], [{ id: 'p1', name: 'the Critic', roleCategory: 'manager' }], []);
  const prompts = selectGeneratedPrompts(state, { firstPart: 'Inner Critic', focus: 'stress' });
  expect(prompts.some((p) => p.text.includes('Inner Critic'))).toBe(false);
  expect(prompts.some((p) => p.text.includes('the Critic'))).toBe(true);
});

it('selectTopInsight returns highest-priority live insight', () => {
  const state = makeState(
    [{ id: 'e1', transcript: '', status: 'enriched' }],
    [
      { id: 'low', type: 'x', title: 'T', body: 'B', icon: '★', accentColor: '#000', priority: 1, isRead: false },
      { id: 'high', type: 'x', title: 'T', body: 'B', icon: '★', accentColor: '#000', priority: 9, isRead: false },
    ],
  );
  expect(selectTopInsight(state)?.id).toBe('high');
});

// ---------------------------------------------------------------------------
// selectPartitionedJobs
// ---------------------------------------------------------------------------

it('selectPartitionedJobs counts inFlight and failed correctly', () => {
  const jobs = [
    makeJob('running'),
    makeJob('queued'),
    makeJob('failed'),
    makeJob('done'),
  ];
  const result = selectPartitionedJobs(jobs);
  expect(result.inFlight).toHaveLength(2);
  expect(result.failedCount).toBe(1);
  expect(result.activityCount).toBe(3);
});

it('selectPartitionedJobs returns same object reference when input unchanged (memoization)', () => {
  const jobs = [makeJob('running')];
  const first = selectPartitionedJobs(jobs);
  const second = selectPartitionedJobs(jobs);
  expect(second).toBe(first);
});
