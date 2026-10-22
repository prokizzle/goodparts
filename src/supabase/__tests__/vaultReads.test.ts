/**
 * The read modules with the vault on (GOO-1034 PR2): each asks the vault instead of PostgREST,
 * sends the same limit (clamped to the vault's page), maps the vault's rows with the mapper the
 * direct read uses, and reads a 404 as the direct read's "nothing". With the vault off (the
 * modules' own tests) none of this runs and no fetch is made.
 */
import { createFakeSupabase } from './fakeSupabaseClient';

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'user-1'),
}));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn(), captureMessage: jest.fn() }));
// `list` stands in for vaultList, whose paging vaultClient.test.ts covers: here each list read is
// held to asking it for the caller's whole limit, not one clamped page.
const mockVault = { on: true, get: jest.fn(), post: jest.fn(), list: jest.fn() };
jest.mock('../../vault/vaultClient', () => ({
  ...jest.requireActual('../../vault/vaultClient'),
  vaultReadsOn: () => mockVault.on,
  vaultGet: (...args: unknown[]) => mockVault.get(...args),
  vaultPost: (...args: unknown[]) => mockVault.post(...args),
  vaultList: (...args: unknown[]) => mockVault.list(...args),
}));

import { loadEntries, loadEntry, loadEntryRowFromVault, loadMoreEntries, loadEntriesWrittenIn } from '../journalEntryFeed';
import { loadInsight, loadInsights } from '../journalInsights';
import { loadPrompts } from '../journalPrompts';
import { listLettersForPart, listLettersForPerson } from '../journalLetters';
import { listPartVisits, listSelfFindingVisits } from '../journalVisits';
import { getSystemEdges, getSystemEdgesForPart } from '../systemEdges';
import { getUndoableMerge } from '../journalEdits';
import { fetchAccountExport } from '../accountExport';
import { loadJournalImportState } from '../journalImports';
import { getEntryStatus, subscribeEntryStatus } from '../journalRealtime';
import {
  loadEntryFindings,
  loadEntryParts,
  loadEntryPersons,
  loadMention,
  loadMentionAppearances,
  loadMentions,
  loadPart,
  loadPartAppearances,
  loadParts,
  loadRelatedParts,
} from '../journalLibrary';
import { createdCursorBefore } from '../../vault/vaultClient';
import { ACCOUNT_EXPORT_FORMAT } from '../accountExportRpc';
import { table } from './fakeSupabaseClient';

const notFound = () => Promise.reject(new Error('not_found [code=404]'));
const refused = () => Promise.reject(new Error('session_mismatch [code=409]'));

const ENTRY = {
  id: 'e1',
  transcript: 'raw',
  cleaned_transcript: 'clean',
  status: 'enriched',
  analysis_error: null,
  title: null,
  mood_primary: null,
  themes: null,
  summary: null,
  created_at: '2026-10-08T11:00:00+00:00',
  updated_at: null,
};

beforeEach(() => {
  mockFake.reset();
  mockVault.on = true;
  mockVault.get.mockReset();
  mockVault.post.mockReset();
  mockVault.list.mockReset();
});

afterEach(() => {
  // Every vault branch goes through the vault alone: no PostgREST read beside it.
  expect(mockFake.calls.filter((c) => c.kind !== 'channel' && c.target !== 'entries')).toEqual([]);
});

describe('the feed', () => {
  it('lists every page up to the limit a refresh asks for, and pages back from the created cursor', async () => {
    // 201 rows: a refresh after scrolling MAX_RELOAD entries, plus the probe row (journalStore
    // loadAll). Clamped to one page, the store read "no more entries" and dropped the rest.
    const scrolled = Array.from({ length: 201 }, (_, i) => ({ ...ENTRY, id: `e${i}` }));
    mockVault.list.mockResolvedValueOnce(scrolled);
    const page = await loadEntries(201);
    expect(page).toHaveLength(201);
    expect(page[0]?.transcript).toBe('clean');
    expect(mockVault.list).toHaveBeenCalledWith('/entries', 201, null);

    mockVault.list.mockResolvedValueOnce([ENTRY]);
    await expect(loadMoreEntries('2026-10-08T11:00:00+00:00', 20)).resolves.toHaveLength(1);
    expect(mockVault.list).toHaveBeenLastCalledWith('/entries', 20, createdCursorBefore('2026-10-08T11:00:00+00:00'));
    expect(mockVault.get).not.toHaveBeenCalled();
  });

  it('reads one entry, and a 404 as null', async () => {
    mockVault.get.mockResolvedValueOnce({ entry: ENTRY });
    await expect(loadEntry('11111111-1111-4111-8111-111111111111')).resolves.toMatchObject({ id: 'e1', status: 'enriched' });
    expect(mockVault.get).toHaveBeenCalledWith('/entries/11111111-1111-4111-8111-111111111111');
    mockVault.get.mockImplementationOnce(notFound);
    await expect(loadEntry('11111111-1111-4111-8111-111111111111')).resolves.toBeNull();
    mockVault.get.mockImplementationOnce(refused);
    await expect(loadEntryRowFromVault('e1')).rejects.toThrow('session_mismatch');
  });

  it('reads the entries written in each range through /entries/written, once per range, merged', async () => {
    mockVault.get.mockResolvedValue({ items: [ENTRY], next_cursor: null });
    const from = new Date('2025-10-01T00:00:00Z');
    const to = new Date('2025-11-01T00:00:00Z');
    const found = await loadEntriesWrittenIn([{ from, to }, { from: to, to: new Date('2025-12-01T00:00:00Z') }], 10);
    expect(found).toHaveLength(1);
    expect(mockVault.get).toHaveBeenCalledTimes(2);
    expect(mockVault.get).toHaveBeenCalledWith('/entries/written', {
      from: '2025-10-01T00:00:00.000Z',
      to: '2025-11-01T00:00:00.000Z',
      limit: 10,
    });
  });
});

describe('the realtime notice', () => {
  it('refetches the changed row through the vault instead of handing on the payload', async () => {
    const onChange = jest.fn();
    const onError = jest.fn();
    await subscribeEntryStatus('e1', onChange, onError);
    const channel = mockFake.channels[0];
    mockVault.get.mockResolvedValueOnce({ entry: ENTRY });
    channel.listeners[0].handler({ new: { id: 'e1', status: 'enriched', transcript: null }, old: {} });
    await new Promise(process.nextTick);
    expect(onChange).toHaveBeenCalledWith(ENTRY);
    expect(mockVault.get).toHaveBeenCalledWith('/entries/e1');

    mockVault.get.mockImplementationOnce(notFound);
    channel.listeners[0].handler({ new: { id: 'e1' }, old: {} });
    await new Promise(process.nextTick);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();

    mockVault.get.mockImplementationOnce(refused);
    channel.listeners[0].handler({ new: { id: 'e1' }, old: {} });
    await new Promise(process.nextTick);
    expect(onError).toHaveBeenCalledWith('session_mismatch [code=409]');
    mockVault.get.mockRejectedValueOnce('plain');
    channel.listeners[0].handler({ new: { id: 'e1' }, old: {} });
    await new Promise(process.nextTick);
    expect(onError).toHaveBeenLastCalledWith('plain');
  });

  it('drops a refetch a later notice overtook, so an older row never lands after a newer one', async () => {
    const onChange = jest.fn();
    const onError = jest.fn();
    await subscribeEntryStatus('e1', onChange, onError);
    const handler = mockFake.channels[0].listeners[0].handler;
    let settleFirst: { resolve: (row: unknown) => void; reject: (e: unknown) => void } = { resolve: () => {}, reject: () => {} };
    mockVault.get.mockImplementationOnce(() => new Promise((resolve, reject) => (settleFirst = { resolve, reject })));
    handler({ new: { id: 'e1', status: 'transcribing' }, old: {} });
    mockVault.get.mockResolvedValueOnce({ entry: { ...ENTRY, status: 'enriched' } });
    handler({ new: { id: 'e1', status: 'enriched' }, old: {} });
    await new Promise(process.nextTick);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ status: 'enriched' }));

    // The first read finishes last: its row is older than what the screen shows, so it is dropped.
    settleFirst.resolve({ entry: { ...ENTRY, status: 'transcribing' } });
    await new Promise(process.nextTick);
    expect(onChange).toHaveBeenCalledTimes(1);

    // An overtaken read that fails says nothing either: the later read spoke for the row.
    mockVault.get.mockImplementationOnce(() => new Promise((resolve, reject) => (settleFirst = { resolve, reject })));
    handler({ new: { id: 'e1' }, old: {} });
    mockVault.get.mockResolvedValueOnce({ entry: ENTRY });
    handler({ new: { id: 'e1' }, old: {} });
    await new Promise(process.nextTick);
    settleFirst.reject(new Error('late failure'));
    await new Promise(process.nextTick);
    expect(onError).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('seeds and polls the watchers from the vault, so a sealed-only reflection reads back', async () => {
    mockVault.get.mockResolvedValueOnce({ entry: { ...ENTRY, reflection: 'A part of you kept watch.' } });
    await expect(getEntryStatus('e1')).resolves.toMatchObject({ status: 'enriched', reflection: 'A part of you kept watch.' });
    expect(mockVault.get).toHaveBeenCalledWith('/entries/e1');
    mockVault.get.mockImplementationOnce(notFound);
    await expect(getEntryStatus('e1')).resolves.toBeNull();
    // No plaintext select beside it: that is the read that answered null for a sealed-only reflection.
    expect(mockFake.calls.filter(table('entries'))).toEqual([]);
  });

  it('hands the payload on as before with the vault off', async () => {
    mockVault.on = false;
    const onChange = jest.fn();
    await subscribeEntryStatus('e1', onChange);
    mockFake.channels[0].listeners[0].handler({ new: { id: 'e1', status: 'enriched' }, old: {} });
    await new Promise(process.nextTick);
    expect(onChange).toHaveBeenCalledWith({ id: 'e1', status: 'enriched' });
    expect(mockVault.get).not.toHaveBeenCalled();
  });
});

const INSIGHT = {
  id: 'i1',
  type: 'pattern',
  title: 'T',
  body: 'B',
  icon: null,
  accent_color: null,
  priority: 1,
  is_read: false,
  created_at: '2026-10-01T00:00:00Z',
  expires_at: null,
};

describe('insights and prompts', () => {
  it('lists the active insights the vault returns, dropping one that expired on the way', async () => {
    mockVault.list.mockResolvedValueOnce([INSIGHT, { ...INSIGHT, id: 'i2', expires_at: '2000-01-01T00:00:00Z' }]);
    const insights = await loadInsights(20);
    expect(insights.map((i) => i.id)).toEqual(['i1']);
    expect(mockVault.list).toHaveBeenCalledWith('/insights', 20);
  });

  it('reads one insight; a 404 and an expired one are null', async () => {
    mockVault.get.mockResolvedValueOnce({ insight: INSIGHT });
    await expect(loadInsight('i1')).resolves.toMatchObject({ id: 'i1' });
    expect(mockVault.get).toHaveBeenCalledWith('/insights/i1');
    mockVault.get.mockResolvedValueOnce({ insight: { ...INSIGHT, expires_at: '2000-01-01T00:00:00Z' } });
    await expect(loadInsight('i1')).resolves.toBeNull();
    mockVault.get.mockImplementationOnce(notFound);
    await expect(loadInsight('i1')).resolves.toBeNull();
    mockVault.get.mockImplementationOnce(refused);
    await expect(loadInsight('i1')).rejects.toThrow('session_mismatch');
  });

  it('lists the open prompts in the server shape', async () => {
    mockVault.list.mockResolvedValueOnce([
      { id: 'p1', type: 'check_in', text: 'Hi', target_kind: 'part', target_id: 'a', target_id_2: null, payload: {}, priority: 2 },
    ]);
    await expect(loadPrompts(150)).resolves.toEqual([
      { id: 'p1', type: 'check_in', text: 'Hi', targetKind: 'part', targetId: 'a', targetId2: null, payload: {}, priority: 2, createdAt: null },
    ]);
    expect(mockVault.list).toHaveBeenCalledWith('/prompts', 150);
  });
});

describe('letters and visits', () => {
  it('lists letters by part or person, keeping only rows that are letters', async () => {
    mockVault.get.mockResolvedValue({
      items: [
        { id: 'e1', created_at: 'c', title: null, letter_kind: 'to_part', letter_part_id: 'a', letter_person_id: null, letter_addressee_name: null },
        { id: 'e2', created_at: 'c', title: null, letter_kind: null },
      ],
      next_cursor: null,
    });
    await expect(listLettersForPart('a', 5)).resolves.toEqual([
      { entryId: 'e1', createdAt: 'c', title: null, letter: { kind: 'to_part', partId: 'a' } },
    ]);
    expect(mockVault.get).toHaveBeenCalledWith('/letters', { part_id: 'a', limit: 5 });
    await listLettersForPerson('m', 5);
    expect(mockVault.get).toHaveBeenLastCalledWith('/letters', { person_id: 'm', limit: 5 });
  });

  it('lists a part\'s Visits and the self-finding practices through /visits', async () => {
    const visit = { id: 'v1', kind: 'part', part_id: 'a', prompt_id: 'q', started_at: 's', completed_at: 'c', stance: 'curious', note: null };
    mockVault.get.mockResolvedValueOnce({ items: [visit, { ...visit, kind: 'self_finding' }], next_cursor: null });
    await expect(listPartVisits('a', 5)).resolves.toEqual([
      { id: 'v1', partId: 'a', promptId: 'q', stance: 'curious', note: null, startedAt: 's', completedAt: 'c' },
    ]);
    expect(mockVault.get).toHaveBeenCalledWith('/visits', { part_id: 'a', limit: 5 });

    const practice = { id: 'v2', kind: 'self_finding', prompt_id: 'q', started_at: 's', completed_at: 'c', label: 'calm', note: 'n' };
    mockVault.get.mockResolvedValueOnce({ items: [practice, visit, { ...practice, id: 'v3' }], next_cursor: null });
    await expect(listSelfFindingVisits(1)).resolves.toEqual({
      status: 'listed',
      rows: [{ id: 'v2', promptId: 'q', label: 'calm', note: 'n', startedAt: 's', completedAt: 'c' }],
    });
    expect(mockVault.get).toHaveBeenLastCalledWith('/visits', { kind: 'self_finding', limit: 1 });
  });
});

const CANDIDATE = {
  edge_id: 'edge-1',
  source_part_id: 'part-a', source_name: 'The Guard', source_role: 'MANAGER',
  source_description: 'Keeps watch.', source_summary: null, source_name_aliases: [], source_beliefs: [], source_triggers: [],
  target_part_id: 'part-b', target_name: 'The Small One', target_role: 'EXILE',
  target_description: null, target_summary: null, target_name_aliases: [], target_beliefs: [], target_triggers: [],
  relationship: 'protects', evidence_count: 2, confirmed: true, confidence: 0.9,
  evidence: [{ entryId: 'entry-1', createdAt: 'now', sourceKind: 'lived_take' }, { entryId: 'entry-2', createdAt: 'now', sourceKind: 'imported_entry' }],
};

describe('the system map, the undoable merge and the export', () => {
  it('reads the edges, for the system and for one part, through the opened candidates', async () => {
    mockVault.get.mockResolvedValue({ items: [CANDIDATE], next_cursor: null });
    const all = await getSystemEdges();
    expect(mockVault.get).toHaveBeenCalledWith('/system/edges', { part_id: null });
    const one = await getSystemEdgesForPart('part-a');
    expect(mockVault.get).toHaveBeenLastCalledWith('/system/edges', { part_id: 'part-a' });
    expect(one).toEqual(all);
  });

  it('reads the undoable merge, null when there is none or the answer is not one', async () => {
    mockVault.get.mockResolvedValueOnce({ merge: { merge_id: 'm1', merged_at: 't', secondary_name: 'Old' } });
    await expect(getUndoableMerge('p1')).resolves.toEqual({ mergeId: 'm1', secondaryName: 'Old' });
    expect(mockVault.get).toHaveBeenCalledWith('/parts/p1/undoable-merge');
    mockVault.get.mockResolvedValueOnce({ merge: { merge_id: 'm1', secondary_name: null } });
    await expect(getUndoableMerge('p1')).resolves.toEqual({ mergeId: 'm1', secondaryName: '' });
    mockVault.get.mockResolvedValueOnce({ merge: null });
    await expect(getUndoableMerge('p1')).resolves.toBeNull();
    mockVault.get.mockResolvedValueOnce({ merge: { merge_id: 7 } });
    await expect(getUndoableMerge('p1')).resolves.toBeNull();
  });

  it('posts /export and parses the document the vault returns', async () => {
    const doc = {
      format: ACCOUNT_EXPORT_FORMAT,
      format_version: 1,
      exported_at: '2026-10-02T17:00:00+00:00',
      account: { id: 'user-1', is_anonymous: true },
      entries: [],
    };
    mockVault.post.mockResolvedValueOnce(doc);
    await expect(fetchAccountExport('user-1')).resolves.toEqual({ ok: true, document: doc });
    expect(mockVault.post).toHaveBeenCalledWith('/export', {}, 'user-1');
  });
});

describe('the import state', () => {
  it('reads the newest run and its suggestions through the vault; the entries list stays direct', async () => {
    mockFake.on(table('entries'), { data: [{ id: 'e1', status: 'enriched', created_at: '2026-10-01T00:00:00Z' }] });
    mockVault.get
      .mockResolvedValueOnce({
        items: [
          { run_id: 'r2', state: 'ready', entry_count: 1, open_count: 1, created_at: '2026-10-02T00:00:00Z', dismissed_at: null },
          { run_id: 'r1', state: 'ready', entry_count: 1, open_count: 0, created_at: '2026-10-01T00:00:00Z', dismissed_at: null },
        ],
        next_cursor: null,
      })
      .mockResolvedValueOnce({
        items: [
          { id: 's1', run_id: 'r2', name: 'The Planner', evidence: [], status: 'open' },
          { id: 's2', run_id: 'r2', name: 'The Gardener', evidence: [], status: 'confirmed' },
        ],
        next_cursor: null,
      });
    const state = await loadJournalImportState();
    expect(state.run?.runId).toBe('r2');
    expect(state.suggestions.map((s) => s.id)).toEqual(['s1']);
    expect(state.keptCount).toBe(1);
    expect(state.entries).toHaveLength(1);
    expect(mockVault.get).toHaveBeenNthCalledWith(1, '/part-suggestion-runs', { source_kind: 'journal_export' });
    expect(mockVault.get).toHaveBeenNthCalledWith(2, '/part-suggestions', { run_id: 'r2' });
  });

  it('stops at the run when there is none yet', async () => {
    mockFake.on(table('entries'), { data: [] });
    mockVault.get.mockResolvedValueOnce({ items: [], next_cursor: null });
    await expect(loadJournalImportState()).resolves.toEqual({ entries: [], run: null, suggestions: [], keptCount: 0 });
    expect(mockVault.get).toHaveBeenCalledTimes(1);
  });
});

const PART = {
  id: 'p1', name: 'The Guard', canonical_name: 'the guard', role_category: 'MANAGER', description: null, summary: null,
  frequency: 3, color: null, first_seen: null, last_seen: null,
};
const PERSON = {
  id: 'm1', name: 'Kai', canonical_name: 'kai', relationship: null, kind: 'person', valence: null, frequency: 2,
  summary: null, first_mentioned: null, last_mentioned: null,
};

describe('the library', () => {
  it('lists parts and people across every page up to the limit: the merge picker asks for 500', async () => {
    const many = Array.from({ length: 250 }, (_, i) => ({ ...PART, id: `p${i}` }));
    mockVault.list.mockResolvedValueOnce(many);
    const parts = await loadParts(500);
    expect(parts).toHaveLength(250);
    expect(parts[249]).toMatchObject({ id: 'p249', roleCategory: 'manager' });
    expect(mockVault.list).toHaveBeenCalledWith('/parts', 500);
    mockVault.list.mockResolvedValueOnce([PERSON]);
    await expect(loadMentions(20)).resolves.toMatchObject([{ id: 'm1', name: 'Kai' }]);
    expect(mockVault.list).toHaveBeenLastCalledWith('/persons', 20);
    expect(mockVault.get).not.toHaveBeenCalled();
  });

  it('reads one part or person by id, null on a 404 and on an empty answer', async () => {
    mockVault.get.mockResolvedValueOnce({ part: PART });
    await expect(loadPart('p1')).resolves.toMatchObject({ id: 'p1' });
    expect(mockVault.get).toHaveBeenCalledWith('/parts/p1');
    mockVault.get.mockImplementationOnce(notFound);
    await expect(loadPart('p1')).resolves.toBeNull();
    mockVault.get.mockResolvedValueOnce({});
    await expect(loadPart('p1')).resolves.toBeNull();
    mockVault.get.mockResolvedValueOnce({ part: null });
    await expect(loadPart('p1')).resolves.toBeNull();
    mockVault.get.mockImplementationOnce(refused);
    await expect(loadPart('p1')).rejects.toThrow('session_mismatch');
    mockVault.get.mockResolvedValueOnce({ person: PERSON });
    await expect(loadMention('m1')).resolves.toMatchObject({ id: 'm1' });
    expect(mockVault.get).toHaveBeenLastCalledWith('/persons/m1');
    mockVault.get.mockImplementationOnce(notFound);
    await expect(loadMention('m1')).resolves.toBeNull();
  });

  it("reads an entry's parts and people off the vault's entry detail, empty for a 404", async () => {
    const detail = {
      entry: {
        ...ENTRY,
        part_rows: [
          { part_id: 'p1', name: 'The Guard', role_category: 'MANAGER', quote: 'q', sentiment: 0.5 },
          { part_id: null, name: 'Gone', role_category: '', quote: null, sentiment: null },
        ],
        person_rows: [
          { person_id: 'm1', name: 'Old', context: 'c', persons: { name: 'New' } },
          { person_id: null, name: 'Unreconciled', context: null, persons: null },
        ],
      },
    };
    mockVault.get.mockResolvedValueOnce(detail);
    await expect(loadEntryParts('e1')).resolves.toEqual([
      { partId: 'p1', name: 'The Guard', roleCategory: 'manager', quote: 'q', sentiment: 0.5 },
    ]);
    expect(mockVault.get).toHaveBeenCalledWith('/entries/e1');
    mockVault.get.mockResolvedValueOnce(detail);
    await expect(loadEntryPersons('e1')).resolves.toEqual([
      { personId: 'm1', name: 'New', context: 'c' },
      { personId: null, name: 'Unreconciled', context: null },
    ]);
    mockVault.get.mockImplementationOnce(notFound);
    await expect(loadEntryParts('e1')).resolves.toEqual([]);
    mockVault.get.mockResolvedValueOnce({ entry: ENTRY });
    await expect(loadEntryPersons('e1')).resolves.toEqual([]);
    mockVault.get.mockImplementationOnce(refused);
    await expect(loadEntryPersons('e1')).rejects.toThrow('session_mismatch');
  });

  it("reads an entry's findings, null for a 404", async () => {
    mockVault.get.mockResolvedValueOnce({
      entry: { id: 'e1', created_at: '2026-10-01T00:00:00Z', occurred_at: null, source: 'take', reflection: null, subject_kind: null, subject_id: null },
    });
    const findings = await loadEntryFindings('e1');
    expect(findings?.fromTake).toBe(true);
    expect(mockVault.get).toHaveBeenCalledWith('/entries/e1/findings');
    mockVault.get.mockImplementationOnce(notFound);
    await expect(loadEntryFindings('e1')).resolves.toBeNull();
  });

  it('reads a part\'s appearances by provenance, both lists in one call each, merged by when written', async () => {
    mockVault.get.mockImplementation((_path: string, params: { provenance: string }) =>
      Promise.resolve({
        items: params.provenance === 'lived'
          ? [{ entry_id: 'e1', quote: 'q', sentiment: null, stance: 'curious', created_at: '2026-10-02T00:00:00Z', entries: { source: 'take', occurred_at: null } }]
          : [
              { entry_id: 'e2', quote: null, sentiment: 1, stance: null, created_at: '2026-10-03T00:00:00Z', entries: { source: 'import', occurred_at: '2026-01-01T00:00:00Z' } },
              { entry_id: null, quote: null, sentiment: null, stance: null, created_at: null },
            ],
        next_cursor: null,
      }),
    );
    const rows = await loadPartAppearances('p1', 10);
    expect(rows.map((r) => r.entryId)).toEqual(['e1', 'e2']);
    expect(rows[1]).toEqual({ entryId: 'e2', quote: null, sentiment: 1, stance: null, createdAt: '2026-10-03T00:00:00Z', source: 'import', occurredAt: '2026-01-01T00:00:00Z' });
    expect(mockVault.get).toHaveBeenCalledWith('/parts/p1/appearances', { provenance: 'lived', limit: 10 });
    expect(mockVault.get).toHaveBeenCalledWith('/parts/p1/appearances', { provenance: 'imported', limit: 10 });
  });

  it("reads a person's appearances and related parts", async () => {
    mockVault.get.mockResolvedValueOnce({
      items: [{ entry_id: 'e1', context: 'c', created_at: 't' }, { entry_id: null, context: null, created_at: null }],
      next_cursor: null,
    });
    await expect(loadMentionAppearances('m1', 100)).resolves.toEqual([{ entryId: 'e1', context: 'c', createdAt: 't' }]);
    expect(mockVault.get).toHaveBeenCalledWith('/persons/m1/appearances', { limit: 100 });

    mockVault.get.mockResolvedValue({
      items: [{ part_id: 'p1', name: 'The Guard', role_category: 'MANAGER', color: '#fff', co_occurrences: 3 }, { part_id: 'p2', name: '' }, 'junk'],
      next_cursor: null,
    });
    await expect(loadRelatedParts('m1')).resolves.toEqual([
      { id: 'p1', name: 'The Guard', roleCategory: 'manager', color: '#fff', coOccurrences: 3 },
    ]);
    expect(mockVault.get).toHaveBeenLastCalledWith('/persons/m1/related-parts', { limit: null });
    await loadRelatedParts('m1', 5);
    expect(mockVault.get).toHaveBeenLastCalledWith('/persons/m1/related-parts', { limit: 5 });
  });
});
