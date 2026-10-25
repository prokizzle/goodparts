/**
 * The library readers of supabase/journalLibrary.ts (GOO-743), read through the vault since
 * GOO-1034 PR4. The vault client and the session gate are replaced; the mappers run for real, so
 * what each test pins is the model a reader hands back from the rows the vault returns. Which route
 * each reader asks, and its 404 handling, is vaultReads.test.ts's.
 */
import { createFakeSupabase, table, type FakeCall } from './fakeSupabaseClient';

const mockFake = createFakeSupabase();
// A getter, because the import below is hoisted above `mockFake`'s initialiser; the module
// reads `supabase` at call time, by which point the fake exists.
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession(),
}));
const mockVault = { get: jest.fn(), list: jest.fn() };
jest.mock('../../vault/vaultClient', () => ({
  ...jest.requireActual('../../vault/vaultClient'),
  vaultGet: (...args: unknown[]) => mockVault.get(...args),
  vaultList: (...args: unknown[]) => mockVault.list(...args),
}));

import {
  loadEntryParts,
  loadEntryPersons,
  loadInsights,
  loadMentionAppearances,
  loadMentions,
  loadPartAppearances,
  loadParts,
  loadRelatedParts,
  markInsightRead,
} from '../journalLibrary';

const NOW = new Date('2026-09-24T12:00:00.000Z');
const PAST = '2026-09-01T00:00:00.000Z';
const FUTURE = '2026-12-01T00:00:00.000Z';

const RLS_DENIED = { code: '42501', message: 'permission denied for table insights', hint: 'check the policy' };

const partRow = {
  id: 'p1',
  name: 'Critic',
  canonical_name: 'critic',
  role_category: 'Manager',
  description: 'keeps score',
  summary: null,
  frequency: 4,
  color: '#aa0000',
  first_seen: PAST,
  last_seen: null,
};

const personRow = {
  id: 'm1',
  name: 'Cora',
  canonical_name: 'cora',
  relationship: ' sister ',
  kind: 'person',
  valence: 0.5,
  frequency: 3,
  summary: null,
  first_mentioned: PAST,
  last_mentioned: null,
};

function insightRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'i1',
    type: 'pattern',
    title: 'Evenings',
    body: 'The critic shows up after work.',
    detail_body: 'Longer read.',
    icon: null,
    accent_color: null,
    priority: 2,
    is_read: false,
    created_at: PAST,
    expires_at: null,
    ...overrides,
  };
}

function fromCalls(target: string): FakeCall[] {
  return mockFake.calls.filter((c) => c.kind === 'from' && c.target === target);
}

/** One page of a vault list answer. */
const page = (items: unknown[]) => ({ items, next_cursor: null });

beforeEach(() => {
  mockFake.reset();
  mockVault.get.mockReset();
  mockVault.list.mockReset();
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('the session gate', () => {
  it('asks the vault nothing when there is no session', async () => {
    mockFake.failSession(new Error('no session'));
    await expect(loadParts()).rejects.toThrow('no session');
    expect(mockVault.list).not.toHaveBeenCalled();
    expect(mockFake.calls).toEqual([]);
  });
});

describe('loadParts and loadMentions', () => {
  it('ask for the most frequent 200 by default and map the rows to the model', async () => {
    mockVault.list.mockResolvedValueOnce([partRow]);
    await expect(loadParts()).resolves.toEqual([
      expect.objectContaining({ id: 'p1', name: 'Critic', roleCategory: 'manager', color: '#aa0000' }),
    ]);
    expect(mockVault.list).toHaveBeenCalledWith('/parts', 200);

    mockVault.list.mockResolvedValueOnce([personRow]);
    await expect(loadMentions()).resolves.toEqual([expect.objectContaining({ id: 'm1', name: 'Cora' })]);
    expect(mockVault.list).toHaveBeenLastCalledWith('/persons', 200);
  });

  it('surface a vault refusal as it came', async () => {
    mockVault.list.mockRejectedValueOnce(new Error('vault_unavailable [code=503 details=vault_reads]'));
    await expect(loadParts()).rejects.toThrow('vault_unavailable [code=503');
  });
});

describe('loadInsights', () => {
  it('maps rows with their evidence and parts, and drops one that expired between the read and render', async () => {
    mockVault.list.mockResolvedValueOnce([
      insightRow({
        insight_entries: [{ entries: { id: 'e1', title: 'Tuesday', summary: null, created_at: PAST } }],
        insight_parts: [{ parts: { id: 'p1', name: 'Critic', role_category: 'Manager' } }],
      }),
      insightRow({ id: 'i2', expires_at: PAST }),
      insightRow({ id: 'i3', expires_at: FUTURE }),
    ]);

    const insights = await loadInsights();

    expect(mockVault.list).toHaveBeenCalledWith('/insights', 20);
    expect(insights.map((i) => i.id)).toEqual(['i1', 'i3']);
    expect(insights[0]).toEqual(
      expect.objectContaining({
        detailBody: 'Longer read.',
        evidence: [expect.objectContaining({ id: 'e1', title: 'Tuesday' })],
        parts: [{ id: 'p1', name: 'Critic', roleCategory: 'manager' }],
      }),
    );
  });
});

describe('markInsightRead', () => {
  it('updates only is_read on the one insight', async () => {
    mockFake.on(table('insights'), { data: null, error: null });

    await markInsightRead('i1');

    expect(fromCalls('insights')[0].ops).toEqual([
      ['update', [{ is_read: true }]],
      ['eq', ['id', 'i1']],
    ]);
  });

  it('throws when the update is refused', async () => {
    mockFake.on(table('insights'), { data: null, error: RLS_DENIED });
    await expect(markInsightRead('i1')).rejects.toThrow('permission denied');
  });
});

describe('loadEntryParts and loadEntryPersons', () => {
  it('drop unresolved parts rather than fabricating an id, and normalise the rest', async () => {
    mockVault.get.mockResolvedValueOnce({
      entry: {
        part_rows: [
          { part_id: 'p1', name: 'Critic', role_category: '', quote: undefined, sentiment: 'x' },
          { part_id: null, name: 'Unresolved', role_category: 'Manager', quote: null, sentiment: null },
        ],
      },
    });
    await expect(loadEntryParts('e1')).resolves.toEqual([
      { partId: 'p1', name: 'Critic', roleCategory: 'unknown', quote: null, sentiment: null },
    ]);
  });

  it('show a rename made after analysis, whichever shape the embed comes back in (GOO-372)', async () => {
    mockVault.get.mockResolvedValueOnce({
      entry: {
        person_rows: [
          { person_id: 'm1', name: 'Kora', context: 'dinner', persons: { name: 'Cora' } },
          { person_id: 'm2', name: 'Bo', context: undefined, persons: [{ name: 'Beau' }] },
          { person_id: 'm3', name: 'Ann', context: null, persons: { name: null } },
        ],
      },
    });
    await expect(loadEntryPersons('e1')).resolves.toEqual([
      { personId: 'm1', name: 'Cora', context: 'dinner' },
      { personId: 'm2', name: 'Beau', context: null },
      { personId: 'm3', name: 'Ann', context: null },
    ]);
  });
});

describe('loadPartAppearances', () => {
  const row = (entryId: string, createdAt: string, entries: Record<string, string>) => ({
    entry_id: entryId,
    quote: null,
    sentiment: null,
    stance: null,
    created_at: createdAt,
    entries,
  });

  /** The vault's answer for each provenance. */
  function answer(lived: unknown[], imported: unknown[]) {
    mockVault.get.mockImplementation((_path: string, params: { provenance: string }) =>
      Promise.resolve(page(params.provenance === 'lived' ? lived : imported)),
    );
  }

  it('keeps newer lived appearances when a part has more kept imports than the limit (GOO-784)', async () => {
    // 100 imports kept today, all written years ago, against two takes from last month: the takes
    // are the newest writing, so they lead, and the oldest imports are what the limit cuts.
    const kept = Array.from({ length: 100 }, (_, i) =>
      row(`i${i}`, NOW.toISOString(), { source: 'import', occurred_at: `20${String(19 - Math.floor(i / 12)).padStart(2, '0')}-01-01T00:00:00Z` }),
    );
    answer([row('t1', '2026-09-03T00:00:00Z', { source: 'take' }), row('t2', '2026-09-02T00:00:00Z', { source: 'take' })], kept);

    const appearances = await loadPartAppearances('p1');

    expect(appearances).toHaveLength(100);
    expect(appearances.slice(0, 2).map((a) => a.entryId)).toEqual(['t1', 't2']);
    expect(appearances.map((a) => a.entryId)).not.toContain('i99');
    expect(mockVault.get).toHaveBeenCalledWith('/parts/p1/appearances', { provenance: 'imported', limit: 100 });
  });

  it('carries stance raw and uncoerced, and drops rows with no entry (GOO-377)', async () => {
    answer(
      [
        { entry_id: 'e1', quote: 'stop', sentiment: 0.2, stance: 'curious', created_at: PAST },
        { entry_id: 'e2', quote: undefined, sentiment: null, stance: 'not-a-known-stance', created_at: undefined },
        { entry_id: 'e3', quote: null, sentiment: 'x', stance: null, created_at: null },
        { entry_id: null, quote: 'orphan', sentiment: 1, stance: 'curious', created_at: PAST },
      ],
      [],
    );

    await expect(loadPartAppearances('p1')).resolves.toEqual([
      { entryId: 'e1', quote: 'stop', sentiment: 0.2, stance: 'curious', createdAt: PAST },
      { entryId: 'e2', quote: null, sentiment: null, stance: 'not-a-known-stance', createdAt: null },
      { entryId: 'e3', quote: null, sentiment: null, stance: null, createdAt: null },
    ]);
  });
});

describe('loadMentionAppearances', () => {
  it('drops rows with no entry and normalises missing fields to null', async () => {
    mockVault.get.mockResolvedValueOnce(
      page([
        { entry_id: 'e1', context: 'dinner', created_at: PAST },
        { entry_id: 'e2', context: undefined, created_at: undefined },
        { entry_id: null, context: 'orphan', created_at: PAST },
      ]),
    );

    await expect(loadMentionAppearances('m1')).resolves.toEqual([
      { entryId: 'e1', context: 'dinner', createdAt: PAST },
      { entryId: 'e2', context: null, createdAt: null },
    ]);
    expect(mockVault.get).toHaveBeenCalledWith('/persons/m1/appearances', { limit: 100 });
  });
});

describe('loadRelatedParts (GOO-307)', () => {
  it('normalises the response defensively and drops rows without an id or name', async () => {
    mockVault.get.mockResolvedValueOnce(
      page([
        { part_id: 'p1', name: 'Critic', role_category: 'MANAGER', color: '#aa0000', co_occurrences: 3 },
        { part_id: 'p2', name: 'Sleeper', role_category: 7, color: 7, co_occurrences: '2' },
        { part_id: 9, name: 'No id' },
        { part_id: 'p3', name: null },
        null,
        'junk',
      ]),
    );

    await expect(loadRelatedParts('m1', 0)).resolves.toEqual([
      { id: 'p1', name: 'Critic', roleCategory: 'manager', color: '#aa0000', coOccurrences: 3 },
      { id: 'p2', name: 'Sleeper', roleCategory: 'unknown', color: null, coOccurrences: 0 },
    ]);
    expect(mockVault.get).toHaveBeenCalledWith('/persons/m1/related-parts', { limit: 0 });
  });
});
