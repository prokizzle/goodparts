/**
 * The Day-Zero import and its part suggestions (journalImports.ts, partSuggestions.ts). The import,
 * the suggestion reads and the confirm go through the vault (GOO-1034 PR4), faked here; the
 * imported-entries list and the dismissals stay direct, through the faked Supabase client.
 */
import { createFakeSupabase, opArgs, rpc, table } from './fakeSupabaseClient';

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() { return mockFake.client; },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'session-user'),
}));
const mockVault = { get: jest.fn(), post: jest.fn() };
jest.mock('../../vault/vaultClient', () => ({
  ...jest.requireActual('../../vault/vaultClient'),
  vaultGet: (...args: unknown[]) => mockVault.get(...args),
  vaultPost: (...args: unknown[]) => mockVault.post(...args),
}));

import { importJournalEntries, loadJournalImportState } from '../journalImports';
import { confirmPartSuggestion, dismissPartSuggestion, dismissPartSuggestionRun } from '../partSuggestions';

beforeEach(() => {
  mockFake.reset();
  mockVault.get.mockReset();
  mockVault.post.mockReset();
});

const onlyCall = (match: ReturnType<typeof rpc>) => {
  const calls = mockFake.calls.filter(match);
  expect(calls).toHaveLength(1);
  return calls[0]!;
};

const unavailable = () => new Error('vault_unavailable [code=503 details=vault_writes]');

describe('importJournalEntries', () => {
  const request = {
    sourceKind: 'journal_export' as const,
    entries: [{ text: 'synthetic past writing about a walk', occurred_at: null }],
    clientKey: 'import:k',
    expectedUid: 'minting-user',
  };

  it('posts the import as the account that minted the key, and returns the batch id', async () => {
    mockVault.post.mockResolvedValueOnce({ batch_id: 'batch-1' });
    await expect(importJournalEntries(request)).resolves.toBe('batch-1');
    expect(mockVault.post).toHaveBeenCalledWith(
      '/imports',
      { source_kind: 'journal_export', entries: request.entries, client_key: 'import:k' },
      'minting-user',
    );
    expect(mockFake.calls).toEqual([]);
  });

  it('surfaces a refusal, the vault switched off included', async () => {
    mockVault.post.mockRejectedValueOnce(new Error('import_entry_too_short [code=422 details=entry 2]'));
    await expect(importJournalEntries(request)).rejects.toThrow('import_entry_too_short [code=422 details=entry 2]');
    mockVault.post.mockRejectedValueOnce(unavailable());
    await expect(importJournalEntries(request)).rejects.toThrow('vault_unavailable');
  });

  it('refuses a reply that is not a batch id', async () => {
    mockVault.post.mockResolvedValueOnce({ batch_id: null });
    await expect(importJournalEntries(request)).rejects.toThrow('import_entries returned no batch id');
  });

  it('sends nothing without a session', async () => {
    mockFake.failSession(new Error('signed out'));
    await expect(importJournalEntries(request)).rejects.toThrow('signed out');
    expect(mockVault.post).not.toHaveBeenCalled();
  });
});

describe('loadJournalImportState', () => {
  it('reads the imported entries direct, the newest run and its suggestions through the vault', async () => {
    mockFake.on(table('entries'), { data: [{ id: 'e1', status: 'enriched', created_at: '2026-10-01T00:00:00Z' }] });
    mockVault.get
      .mockResolvedValueOnce({
        items: [{ run_id: 'r1', state: 'ready', entry_count: 1, open_count: 1, created_at: '2026-10-01T00:00:00Z', dismissed_at: null }],
      })
      .mockResolvedValueOnce({
        items: [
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
    expect(opArgs(entries, 'select')).toEqual(['id,status,created_at']);
    expect(opArgs(entries, 'eq')).toEqual(['source', 'import']);
    expect(mockVault.get).toHaveBeenNthCalledWith(1, '/part-suggestion-runs', { source_kind: 'journal_export' });
    expect(mockVault.get).toHaveBeenNthCalledWith(2, '/part-suggestions', { run_id: 'r1' });
    // No plaintext read of the suggestions or their runs beside the vault's.
    expect(mockFake.calls.filter((c) => c.target !== 'entries')).toEqual([]);
  });

  it('skips the suggestion read when there is no run yet', async () => {
    mockFake.on(table('entries'), { data: [] });
    mockVault.get.mockResolvedValueOnce({ items: [] });
    await expect(loadJournalImportState()).resolves.toEqual({ entries: [], run: null, suggestions: [], keptCount: 0 });
    expect(mockVault.get).toHaveBeenCalledTimes(1);
  });

  it('surfaces a failed read from any of the three', async () => {
    mockFake.on(table('entries'), { error: { message: 'boom-entries' } });
    mockVault.get.mockResolvedValueOnce({ items: [] });
    await expect(loadJournalImportState()).rejects.toThrow('boom-entries');

    mockFake.reset();
    mockVault.get.mockRejectedValueOnce(new Error('vault_unavailable [code=503 details=vault_reads]'));
    await expect(loadJournalImportState()).rejects.toThrow('vault_unavailable');

    mockFake.reset();
    mockVault.get
      .mockResolvedValueOnce({ items: [{ run_id: 'r1', state: 'ready', entry_count: 1 }] })
      .mockRejectedValueOnce(new Error('boom-suggestions'));
    await expect(loadJournalImportState()).rejects.toThrow('boom-suggestions');
  });
});

describe('part suggestion verdicts', () => {
  it('confirms, with an optional rename, as the session account, and returns the part id', async () => {
    mockVault.post.mockResolvedValue({ id: 'part-1' });
    await expect(confirmPartSuggestion('s1')).resolves.toBe('part-1');
    await expect(confirmPartSuggestion('s1', 'The Gardener')).resolves.toBe('part-1');
    expect(mockVault.post.mock.calls).toEqual([
      ['/part-suggestions/s1/confirm', { name: null }, 'session-user'],
      ['/part-suggestions/s1/confirm', { name: 'The Gardener' }, 'session-user'],
    ]);
    expect(mockFake.calls).toEqual([]);
  });

  it('refuses a confirm reply that is not a part id', async () => {
    mockVault.post.mockResolvedValueOnce({ id: 4 });
    await expect(confirmPartSuggestion('s1')).rejects.toThrow('confirm_part_suggestion returned no part id');
  });

  it('dismisses one suggestion or the whole batch', async () => {
    await expect(dismissPartSuggestion('s1')).resolves.toBeUndefined();
    await expect(dismissPartSuggestionRun('r1')).resolves.toBeUndefined();
    expect(onlyCall(rpc('dismiss_part_suggestion')).args).toEqual([{ p_suggestion_id: 's1' }]);
    expect(onlyCall(rpc('dismiss_part_suggestion_run')).args).toEqual([{ p_run_id: 'r1' }]);
  });

  it('surfaces refusals', async () => {
    mockVault.post.mockRejectedValueOnce(new Error('suggestion_not_open [code=409]'));
    await expect(confirmPartSuggestion('s1')).rejects.toThrow('suggestion_not_open');
    mockFake.on(rpc('dismiss_part_suggestion'), { error: { message: 'suggestion_not_found', code: 'P0002' } });
    await expect(dismissPartSuggestion('s1')).rejects.toThrow('suggestion_not_found');
  });
});
