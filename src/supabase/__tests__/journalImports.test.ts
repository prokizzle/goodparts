import { createFakeSupabase, opArgs, rpc, table } from './fakeSupabaseClient';
import { EXPECTED_CALLER_HEADER } from '../expectedCaller';

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() { return mockFake.client; },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'session-user'),
}));

import { importJournalEntries, loadJournalImportState } from '../journalImports';
import { confirmPartSuggestion, dismissPartSuggestion, dismissPartSuggestionRun } from '../partSuggestions';

beforeEach(() => mockFake.reset());

const onlyCall = (match: ReturnType<typeof rpc>) => {
  const calls = mockFake.calls.filter(match);
  expect(calls).toHaveLength(1);
  return calls[0]!;
};

describe('importJournalEntries', () => {
  const request = {
    sourceKind: 'journal_export' as const,
    entries: [{ text: 'synthetic past writing about a walk', occurred_at: null }],
    clientKey: 'import:k',
    expectedUid: 'minting-user',
  };

  it('calls import_entries as the account that minted the key, and returns the batch id', async () => {
    mockFake.on(rpc('import_entries'), { data: 'batch-1' });
    await expect(importJournalEntries(request)).resolves.toBe('batch-1');
    const call = onlyCall(rpc('import_entries'));
    expect(call.args).toEqual([{ p_source_kind: 'journal_export', p_entries: request.entries, p_client_key: 'import:k' }]);
    expect(call.ops).toContainEqual(['setHeader', [EXPECTED_CALLER_HEADER, 'minting-user']]);
  });

  it('surfaces a refusal with its code and detail', async () => {
    mockFake.on(rpc('import_entries'), { error: { message: 'import_entry_too_short', code: '22023', details: 'entry 2' } });
    await expect(importJournalEntries(request)).rejects.toThrow('import_entry_too_short [code=22023 details=entry 2]');
  });

  it('refuses a reply that is not a batch id', async () => {
    mockFake.on(rpc('import_entries'), { data: null });
    await expect(importJournalEntries(request)).rejects.toThrow('import_entries returned no batch id');
  });

  it('sends nothing without a session', async () => {
    mockFake.failSession(new Error('signed out'));
    await expect(importJournalEntries(request)).rejects.toThrow('signed out');
    expect(mockFake.calls).toEqual([]);
  });
});

describe('loadJournalImportState', () => {
  it('reads the imported entries, the newest suggestion run and its open suggestions', async () => {
    mockFake.on(table('entries'), { data: [{ id: 'e1', status: 'enriched', created_at: '2026-10-01T00:00:00Z' }] });
    mockFake.on(table('part_suggestion_run_status'), {
      data: [{ run_id: 'r1', state: 'ready', entry_count: 1, open_count: 1, created_at: '2026-10-01T00:00:00Z', dismissed_at: null }],
    });
    mockFake.on(table('part_suggestions'), {
      data: [
        { id: 's1', run_id: 'r1', name: 'The Planner', evidence: [], status: 'open' },
        { id: 's2', run_id: 'r1', name: 'The Gardener', evidence: [], status: 'confirmed' },
      ],
    });

    const state = await loadJournalImportState();
    expect(state.entries.map((e) => e.id)).toEqual(['e1']);
    expect(state.run?.runId).toBe('r1');
    // A kept suggestion is counted, never offered again.
    expect(state.suggestions.map((s) => s.id)).toEqual(['s1']);
    expect(state.keptCount).toBe(1);

    const entries = mockFake.calls.find(table('entries'))!;
    expect(opArgs(entries, 'eq')).toEqual(['source', 'import']);
    const runs = mockFake.calls.find(table('part_suggestion_run_status'))!;
    expect(opArgs(runs, 'eq')).toEqual(['source_kind', 'journal_export']);
    const suggestions = mockFake.calls.find(table('part_suggestions'))!;
    expect(opArgs(suggestions, 'eq')).toEqual(['run_id', 'r1']);
    expect(opArgs(suggestions, 'in')).toEqual(['status', ['open', 'confirmed']]);
  });

  it('skips the suggestion read when there is no run yet', async () => {
    mockFake.on(table('entries'), { data: [] });
    mockFake.on(table('part_suggestion_run_status'), { data: [] });
    await expect(loadJournalImportState()).resolves.toEqual({ entries: [], run: null, suggestions: [], keptCount: 0 });
    expect(mockFake.calls.some(table('part_suggestions'))).toBe(false);
  });

  it('surfaces a failed read from any of the three', async () => {
    mockFake.on(table('entries'), { error: { message: 'boom-entries' } });
    await expect(loadJournalImportState()).rejects.toThrow('boom-entries');

    mockFake.reset();
    mockFake.on(table('part_suggestion_run_status'), { error: { message: 'boom-runs' } });
    await expect(loadJournalImportState()).rejects.toThrow('boom-runs');

    mockFake.reset();
    mockFake.on(table('part_suggestion_run_status'), { data: [{ run_id: 'r1', state: 'ready', entry_count: 1 }] });
    mockFake.on(table('part_suggestions'), { error: { message: 'boom-suggestions' } });
    await expect(loadJournalImportState()).rejects.toThrow('boom-suggestions');
  });
});

describe('part suggestion verdicts', () => {
  it('confirms, with an optional rename, as the session account, and returns the part id', async () => {
    mockFake.on(rpc('confirm_part_suggestion'), { data: 'part-1' });
    await expect(confirmPartSuggestion('s1')).resolves.toBe('part-1');
    await expect(confirmPartSuggestion('s1', 'The Gardener')).resolves.toBe('part-1');
    const calls = mockFake.calls.filter(rpc('confirm_part_suggestion'));
    expect(calls.map((c) => c.args)).toEqual([[{ p_suggestion_id: 's1', p_name: null }], [{ p_suggestion_id: 's1', p_name: 'The Gardener' }]]);
    expect(calls[0].ops).toContainEqual(['setHeader', [EXPECTED_CALLER_HEADER, 'session-user']]);
  });

  it('refuses a confirm reply that is not a part id', async () => {
    mockFake.on(rpc('confirm_part_suggestion'), { data: 4 });
    await expect(confirmPartSuggestion('s1')).rejects.toThrow('confirm_part_suggestion returned no part id');
  });

  it('dismisses one suggestion or the whole batch', async () => {
    await expect(dismissPartSuggestion('s1')).resolves.toBeUndefined();
    await expect(dismissPartSuggestionRun('r1')).resolves.toBeUndefined();
    expect(onlyCall(rpc('dismiss_part_suggestion')).args).toEqual([{ p_suggestion_id: 's1' }]);
    expect(onlyCall(rpc('dismiss_part_suggestion_run')).args).toEqual([{ p_run_id: 'r1' }]);
  });

  it('surfaces refusals', async () => {
    mockFake.on(rpc('confirm_part_suggestion'), { error: { message: 'suggestion_not_open', code: 'P0001' } });
    await expect(confirmPartSuggestion('s1')).rejects.toThrow('suggestion_not_open');
    mockFake.on(rpc('dismiss_part_suggestion'), { error: { message: 'suggestion_not_found', code: 'P0002' } });
    await expect(dismissPartSuggestion('s1')).rejects.toThrow('suggestion_not_found');
  });
});
