import type { EntryFindings } from '../../../../supabase/entryFindingsMapper';
import {
  INITIAL_ENTRY_COMPLETION_STATE as INITIAL,
  entryCompletionReducer as reduce,
  type EntryCompletionEvent,
  type EntryCompletionState,
} from '../entryCompletionState';
import { WATCH_WINDOW_MS } from '../refetchSchedule';

const NOW = 1_000_000;
const found = (entryId = 'e1'): EntryFindings => ({
  entryId,
  effectiveAtMs: NOW - 60_000,
  reflection: null,
  subject: null,
  parts: [],
  people: [],
  insightIds: [],
  fromTake: true,
});

const statuses = (
  map: Record<string, string>,
  over: Partial<Extract<EntryCompletionEvent, { type: 'statuses' }>> = {},
): EntryCompletionEvent => ({
  type: 'statuses',
  statuses: map,
  finishedAt: {},
  nowMs: NOW,
  promptKeys: ['k1'],
  homeActive: true,
  takeInFlight: false,
  ...over,
});

const run = (...events: EntryCompletionEvent[]): EntryCompletionState => events.reduce(reduce, INITIAL);
/** A card for e1: seen running, then enriched. */
const withCard = (...events: EntryCompletionEvent[]) =>
  run(statuses({ e1: 'analyzing' }), statuses({ e1: 'enriched' }), ...events);

describe('when a card appears', () => {
  it('shows nothing for entries already done at the first snapshot', () => {
    expect(run(statuses({ e1: 'enriched' })).card).toBeNull();
  });

  it('shows nothing for an entry that arrives already enriched', () => {
    expect(run(statuses({}), statuses({ e1: 'enriched' })).card).toBeNull();
  });

  it('shows a card when an entry moves from running to enriched', () => {
    const { card } = run(
      statuses({ e1: 'analyzing' }),
      statuses({ e1: 'enriched' }, { finishedAt: { e1: NOW - 500 }, promptKeys: ['a', 'b'] }),
    );
    expect(card).toEqual({
      entryId: 'e1',
      enrichedAtMs: NOW - 500,
      windowEndsAtMs: NOW - 500 + WATCH_WINDOW_MS,
      baselinePromptKeys: ['a', 'b'],
      findings: null,
      loadState: 'loading',
      windowClosed: false,
      seenFinal: false,
      feedbackEligible: true,
      phase1Given: false,
      spokenPhase2: [],
      phase2Announcements: 0,
    });
  });

  it('starts closed for a completion found after its window', () => {
    const { card } = run(
      statuses({ e1: 'analyzing' }),
      statuses({ e1: 'enriched' }, { finishedAt: { e1: NOW - WATCH_WINDOW_MS } }),
    );
    expect(card?.windowClosed).toBe(true);
  });

  it('dates the window from now when the status carries no finish time', () => {
    expect(withCard().card?.enrichedAtMs).toBe(NOW);
  });

  it('stays silent when Home was not in front at completion', () => {
    const { card } = run(statuses({ e1: 'analyzing' }), statuses({ e1: 'enriched' }, { homeActive: false }));
    expect(card).toMatchObject({ feedbackEligible: false, phase1Given: true });
  });

  it('makes no card for an entry that finishes while a take is in flight: that take brings the next', () => {
    const state = run(statuses({ e1: 'analyzing' }), statuses({ e1: 'enriched' }, { takeInFlight: true }));
    expect(state.card).toBeNull();
    expect(state.previousStatuses).toEqual({ e1: 'enriched' });
  });

  it('keeps only the latest of two completions', () => {
    const { card } = run(
      statuses({ e2: 'analyzing', e1: 'analyzing' }),
      statuses({ e2: 'enriched', e1: 'enriched' }),
    );
    expect(card?.entryId).toBe('e2');
    const next = reduce(run(statuses({ e1: 'analyzing', e2: 'analyzing' }), statuses({ e1: 'enriched', e2: 'analyzing' })),
      statuses({ e1: 'enriched', e2: 'enriched' }));
    expect(next.card?.entryId).toBe('e2');
  });

  it('starts a fresh card when the same entry is analysed again', () => {
    const first = withCard({ type: 'findingsLoaded', entryId: 'e1', findings: found() });
    const again = [statuses({ e1: 'analyzing' }), statuses({ e1: 'enriched' }, { nowMs: NOW + 5 })].reduce(reduce, first);
    expect(again.card).toMatchObject({ entryId: 'e1', findings: null, loadState: 'loading', enrichedAtMs: NOW + 5 });
  });

  it('returns the same state when the statuses did not change', () => {
    const state = run(statuses({ e1: 'analyzing' }));
    expect(reduce(state, statuses({ e1: 'analyzing' }))).toBe(state);
  });

  it('records changed statuses that finish nothing', () => {
    const state = run(statuses({ e1: 'analyzing' }), statuses({ e1: 'mapping' }));
    expect(state.previousStatuses).toEqual({ e1: 'mapping' });
    expect(state.card).toBeNull();
    expect(reduce(state, statuses({ e1: 'mapping', e2: 'received' })).previousStatuses).toEqual({ e1: 'mapping', e2: 'received' });
  });
});

describe('findings', () => {
  it('applies loaded findings', () => {
    expect(withCard({ type: 'findingsLoaded', entryId: 'e1', findings: found() }).card)
      .toMatchObject({ findings: found(), loadState: 'ready' });
  });

  it('ignores a result for another entry', () => {
    const state = withCard();
    expect(reduce(state, { type: 'findingsLoaded', entryId: 'e0', findings: found('e0') })).toBe(state);
    expect(reduce(state, { type: 'findingsFailed', entryId: 'e0' })).toBe(state);
    expect(reduce(INITIAL, { type: 'windowClosed', entryId: 'e1' })).toBe(INITIAL);
  });

  it('drops the card when the entry is gone', () => {
    expect(withCard({ type: 'findingsLoaded', entryId: 'e1', findings: null }).card).toBeNull();
  });

  it('drops the card for an imported or backdated entry: it was not recorded here', () => {
    const imported = { ...found(), fromTake: false };
    expect(withCard({ type: 'findingsLoaded', entryId: 'e1', findings: imported }).card).toBeNull();
  });

  it('fails the first read, but keeps what an earlier read found', () => {
    expect(withCard({ type: 'findingsFailed', entryId: 'e1' }).card?.loadState).toBe('failed');
    const kept = withCard(
      { type: 'findingsLoaded', entryId: 'e1', findings: found() },
      { type: 'findingsFailed', entryId: 'e1' },
    ).card;
    expect(kept).toMatchObject({ loadState: 'ready', findings: found() });
  });
});

describe('when the card goes away', () => {
  it('goes on dismiss', () => {
    expect(withCard({ type: 'dismiss' }).card).toBeNull();
  });

  it('goes on reset, with the snapshot, so nothing after a switch counts as a transition', () => {
    expect(withCard({ type: 'reset', baseline: null })).toEqual(INITIAL);
  });

  it('goes on reset, keeping a baseline when given one, so a take in flight still finishes', () => {
    const state = run(statuses({ e1: 'analyzing' }), { type: 'reset', baseline: { e1: 'analyzing' } });
    expect(state).toEqual({ previousStatuses: { e1: 'analyzing' }, card: null });
    expect(reduce(state, statuses({ e1: 'enriched' })).card?.entryId).toBe('e1');
  });

  it('goes when the entry it shows is opened, and not for another', () => {
    expect(withCard({ type: 'dismissEntry', entryId: 'e1' }).card).toBeNull();
    expect(withCard({ type: 'dismissEntry', entryId: 'e2' }).card?.entryId).toBe('e1');
  });

  it('stays when Home blurs before it has been seen after the window closed', () => {
    expect(withCard({ type: 'homeBlurred' }).card).not.toBeNull();
    expect(withCard({ type: 'windowClosed', entryId: 'e1' }, { type: 'homeBlurred' }).card).not.toBeNull();
    expect(reduce(INITIAL, { type: 'homeBlurred' })).toBe(INITIAL);
  });

  it('goes when Home blurs after showing it with the window closed', () => {
    const state = withCard({ type: 'windowClosed', entryId: 'e1' }, { type: 'seenFinal', entryId: 'e1' });
    expect(state.card?.seenFinal).toBe(true);
    expect(reduce(state, { type: 'homeBlurred' }).card).toBeNull();
  });
});

describe('feedback latches', () => {
  it('latches phase 1 and the phase-2 items it has spoken', () => {
    const { card } = withCard(
      { type: 'phase1Given', entryId: 'e1', keys: [] },
      { type: 'phase2Spoken', entryId: 'e1', keys: ['insight'] },
      { type: 'phase2Spoken', entryId: 'e1', keys: ['prompts', 'insight'] },
    );
    expect(card).toMatchObject({ phase1Given: true, spokenPhase2: ['insight', 'prompts'], phase2Announcements: 2 });
  });

  it('counts late items already present at phase 1 as spoken, without using an update', () => {
    const { card } = withCard({ type: 'phase1Given', entryId: 'e1', keys: ['reflection'] });
    expect(card).toMatchObject({ phase1Given: true, spokenPhase2: ['reflection'], phase2Announcements: 0 });
  });
});
