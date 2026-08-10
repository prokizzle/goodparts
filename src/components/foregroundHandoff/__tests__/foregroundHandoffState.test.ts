import {
  effectiveEntryStatuses,
  eligibleHandoffIds,
  findNewlyEnriched,
  foregroundHandoffReducer,
  handoffContent,
  INITIAL_FOREGROUND_HANDOFF_STATE,
  mergeHandoffIds,
  presentableHandoffIds,
  unseenHandoffIds,
} from '../foregroundHandoffState';

describe('foreground analysis handoff', () => {
  it('reduces baseline, transition, coalescing, dedupe, and dismissal', () => {
    expect(foregroundHandoffReducer(
      INITIAL_FOREGROUND_HANDOFF_STATE,
      { type: 'coalesce' },
    )).toBe(INITIAL_FOREGROUND_HANDOFF_STATE);
    const baseline = foregroundHandoffReducer(INITIAL_FOREGROUND_HANDOFF_STATE, {
      type: 'statuses',
      statuses: { one: 'analyzing', two: 'analyzing' },
      active: true,
      pathname: '/settings',
    });
    expect(baseline.pending).toEqual([]);

    const oneReady = foregroundHandoffReducer(baseline, {
      type: 'statuses',
      statuses: { one: 'enriched', two: 'analyzing' },
      active: true,
      pathname: '/settings',
    });
    expect(oneReady).toMatchObject({ pending: ['one'], seen: ['one'], ready: false });

    const twoReady = foregroundHandoffReducer(oneReady, {
      type: 'statuses',
      statuses: { one: 'enriched', two: 'enriched' },
      active: true,
      pathname: '/settings',
    });
    expect(twoReady.pending).toEqual(['one', 'two']);
    expect(foregroundHandoffReducer(twoReady, { type: 'coalesce' }).ready).toBe(true);

    const repeated = foregroundHandoffReducer(twoReady, {
      type: 'statuses',
      statuses: { one: 'analyzing', two: 'enriched' },
      active: true,
      pathname: '/settings',
    });
    expect(foregroundHandoffReducer(repeated, {
      type: 'statuses',
      statuses: { one: 'enriched', two: 'enriched' },
      active: true,
      pathname: '/settings',
    }).pending).toEqual(['one', 'two']);

    expect(foregroundHandoffReducer(twoReady, { type: 'dismiss' })).toMatchObject({
      pending: [],
      seen: ['one', 'two'],
      ready: false,
    });
  });

  it('records but does not queue completions in the background or on Journal', () => {
    const baseline = {
      ...INITIAL_FOREGROUND_HANDOFF_STATE,
      previousStatuses: { one: 'analyzing' },
    };
    for (const event of [
      { active: false, pathname: '/settings' },
      { active: true, pathname: '/journal' },
    ]) {
      expect(foregroundHandoffReducer(baseline, {
        type: 'statuses',
        statuses: { one: 'enriched' },
        ...event,
      })).toMatchObject({ pending: [], seen: ['one'] });
    }
  });

  it('uses live pipeline status over the entry snapshot', () => {
    expect(effectiveEntryStatuses(
      [{ id: 'one', status: 'analyzing' }, { id: 'two', status: 'enriched' }],
      { one: { status: 'enriched' } },
    )).toEqual({ one: 'enriched', two: 'enriched' });
  });

  it('only reports real transitions to enriched after the initial baseline', () => {
    const baseline = { one: 'analyzing', two: 'enriched', three: 'failed' };
    expect(findNewlyEnriched(null, baseline)).toEqual([]);
    expect(findNewlyEnriched(baseline, {
      one: 'enriched',
      two: 'enriched',
      three: 'analyzing',
    })).toEqual(['one']);
    expect(findNewlyEnriched(baseline, { ...baseline, oldPage: 'enriched' })).toEqual([]);
  });

  it('skips Journal and the matching entry without hiding other completions', () => {
    expect(eligibleHandoffIds(['one'], '/journal')).toEqual([]);
    expect(eligibleHandoffIds(['one', 'two'], '/entry/one')).toEqual(['two']);
    expect(eligibleHandoffIds(['one'], '/settings')).toEqual(['one']);
  });

  it('deduplicates a session and coalesces pending completions immutably', () => {
    expect(unseenHandoffIds(['one', 'two'], ['one'])).toEqual(['two']);
    expect(mergeHandoffIds(['one'], ['one', 'two'])).toEqual(['one', 'two']);
  });

  it('only presents a ready queue while active and unblocked', () => {
    const pending = ['one'];
    expect(presentableHandoffIds(pending, true, false, true)).toBe(pending);
    expect(presentableHandoffIds(pending, false, false, true)).toEqual([]);
    expect(presentableHandoffIds(pending, true, true, true)).toEqual([]);
    expect(presentableHandoffIds(pending, true, false, false)).toEqual([]);
  });

  it('routes one completion to its entry', () => {
    expect(handoffContent(['one'])).toEqual({
      title: 'Your entry is ready',
      action: 'View',
      accessibilityLabel: 'Your entry is ready. View entry',
      accessibilityHint: 'Opens the completed entry',
      route: '/entry/one',
    });
  });

  it('coalesces multiple completions into Activity copy and routing', () => {
    expect(handoffContent(['one', 'two'])).toEqual({
      title: '2 entries are ready',
      action: 'View',
      accessibilityLabel: '2 entries are ready. View activity',
      accessibilityHint: 'Opens analysis activity',
      route: '/activity',
    });
  });
});
