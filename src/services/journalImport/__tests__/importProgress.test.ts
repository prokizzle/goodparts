import { IMPORT_SETTLE_GRACE_MS, IMPORT_STAGGER_MS, importProgress } from '../importProgress';
import type { SuggestionRunState } from '../importProgress';

const T0 = Date.parse('2026-10-01T00:00:00Z');
const entry = (status: string) => ({ id: status, status, createdAtMs: T0 });
const run = (over: Partial<SuggestionRunState> = {}): SuggestionRunState => ({
  runId: 'r1',
  state: 'pending',
  entryCount: 2,
  openCount: 0,
  createdAtMs: T0,
  dismissed: false,
  ...over,
});

describe('importProgress', () => {
  it('counts settled and failed entries', () => {
    const progress = importProgress({ entries: [entry('enriched'), entry('failed'), entry('analyzing')], run: null, nowMs: T0 });
    expect(progress).toEqual({ total: 3, settled: 2, failed: 1, stalled: 0, entriesDone: false, suggestions: 'reading', openCount: 0, stillReading: true });
  });

  it('is reading while the batch is pending and not overdue', () => {
    expect(importProgress({ entries: [entry('enriched')], run: run(), nowMs: T0 }).suggestions).toBe('reading');
  });

  it('shows suggestions as soon as any are open, even while more are coming', () => {
    expect(importProgress({ entries: [entry('enriched')], run: run({ openCount: 2 }), nowMs: T0 })).toMatchObject({ suggestions: 'ready', openCount: 2, stillReading: true });
  });

  it('is done once every suggestion is handled, or the batch was dismissed, with a part kept', () => {
    expect(importProgress({ entries: [entry('enriched')], run: run({ state: 'ready' }), keptCount: 1, nowMs: T0 }).suggestions).toBe('done');
    expect(importProgress({ entries: [entry('enriched')], run: run({ dismissed: true, openCount: 3 }), keptCount: 2, nowMs: T0 })).toMatchObject({
      suggestions: 'done',
      openCount: 0,
      stillReading: false,
    });
    expect(importProgress({ entries: [entry('enriched')], run: run({ state: 'ready', openCount: 1 }), nowMs: T0 }).stillReading).toBe(false);
  });

  it('says when nothing was found, and when nothing could be read', () => {
    expect(importProgress({ entries: [entry('enriched')], run: run({ state: 'empty' }), nowMs: T0 }).suggestions).toBe('none');
    expect(importProgress({ entries: [entry('enriched')], run: run({ state: 'unparseable' }), nowMs: T0 }).suggestions).toBe('unreadable');
  });

  it('reads a long-pending batch as settled (decision 020)', () => {
    const entries = [entry('enriched'), entry('enriched')];
    const late = T0 + 2 * IMPORT_STAGGER_MS + IMPORT_SETTLE_GRACE_MS + 1;
    expect(importProgress({ entries, run: run(), nowMs: late })).toMatchObject({ suggestions: 'none', stillReading: false });
    expect(importProgress({ entries, run: null, nowMs: late }).suggestions).toBe('none');
    // Without a timestamp nothing is ever overdue.
    expect(importProgress({ entries: [{ id: 'x', status: 'enriched', createdAtMs: null }], run: null, nowMs: late }).suggestions).toBe('reading');
  });

  it('never says parts were kept when every suggestion was let go', () => {
    expect(importProgress({ entries: [entry('enriched')], run: run({ state: 'ready' }), keptCount: 0, nowMs: T0 }).suggestions).toBe('let_go');
    expect(importProgress({ entries: [entry('enriched')], run: run({ state: 'ready' }), nowMs: T0 }).suggestions).toBe('let_go');
    expect(importProgress({ entries: [entry('enriched')], run: run({ dismissed: true, openCount: 2 }), nowMs: T0 })).toMatchObject({
      suggestions: 'let_go',
      openCount: 0,
    });
  });

  it('stops waiting on entries that never settle once the import is overdue (decision 020)', () => {
    const entries = [entry('enriched'), entry('analyzing'), entry('received')];
    const onTime = importProgress({ entries, run: null, nowMs: T0 });
    expect(onTime).toMatchObject({ entriesDone: false, stalled: 0 });
    const late = T0 + 3 * IMPORT_STAGGER_MS + IMPORT_SETTLE_GRACE_MS + 1;
    expect(importProgress({ entries, run: null, nowMs: late })).toMatchObject({ settled: 1, stalled: 2, entriesDone: true, stillReading: false });
  });
});
