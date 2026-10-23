/**
 * The library readers of supabase/journalLibrary.ts, driven against the recording fake
 * (GOO-743). Only the Supabase client and the session gate are replaced; the mappers, the
 * schema-error predicates and the PostgREST error translation run for real, so what each test
 * pins is the query the reader sends and the model it hands back.
 */
import { createFakeSupabase, opArgs, rpc, table, type FakeCall } from './fakeSupabaseClient';

const mockFake = createFakeSupabase();
// A getter, because the import below is hoisted above `mockFake`'s initialiser; the module
// reads `supabase` at call time, by which point the fake exists.
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession(),
}));

import {
  loadEntryFindings,
  loadEntryParts,
  loadEntryPersons,
  loadInsight,
  loadInsights,
  loadMention,
  loadMentionAppearances,
  loadMentions,
  loadPart,
  loadPartAppearances,
  loadParts,
  loadRelatedParts,
  markInsightRead,
} from '../journalLibrary';

const NOW = new Date('2026-09-24T12:00:00.000Z');
const PAST = '2026-09-01T00:00:00.000Z';
const FUTURE = '2026-12-01T00:00:00.000Z';

const PART_COLUMNS = 'id,name,canonical_name,role_category,description,summary,frequency,color,first_seen,last_seen';
const PERSON_COLUMNS =
  'id,name,canonical_name,relationship,kind,valence,frequency,summary,first_mentioned,last_mentioned';
const INSIGHT_COLUMNS = 'id,type,title,body,detail_body,icon,accent_color,priority,is_read,created_at,expires_at';
const LEGACY_INSIGHT_COLUMNS = 'id,type,title,body,icon,accent_color,priority,is_read,created_at,expires_at';
const EVIDENCE_EMBED = 'insight_entries(entries(id,title,summary,created_at))';
const PARTS_EMBED = 'insight_parts(parts(id,name,role_category))';
const INSIGHT_SELECT = `${INSIGHT_COLUMNS},${EVIDENCE_EMBED},${PARTS_EMBED}`;
const LEGACY_INSIGHT_SELECT = `${LEGACY_INSIGHT_COLUMNS},${EVIDENCE_EMBED}`;

const MISSING_DETAIL = { code: '42703', message: 'column insights.detail_body does not exist' };
const MISSING_EMBED = {
  code: 'PGRST200',
  message: "Could not find a relationship between 'insights' and 'insight_entries' in the schema cache",
};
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

function selects(target: string): unknown[] {
  return fromCalls(target).map((c) => opArgs(c, 'select')?.[0]);
}

beforeEach(() => {
  mockFake.reset();
  jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('the session gate', () => {
  it('sends nothing when there is no session', async () => {
    mockFake.failSession(new Error('no session'));
    await expect(loadParts()).rejects.toThrow('no session');
    expect(mockFake.calls).toEqual([]);
  });
});

describe('loadParts', () => {
  it('asks for the most frequent 200 parts and maps them to the model', async () => {
    mockFake.on(table('parts'), { data: [partRow], error: null });

    const parts = await loadParts();

    const [call] = fromCalls('parts');
    expect(call.ops).toEqual([
      ['select', [PART_COLUMNS]],
      ['order', ['frequency', { ascending: false }]],
      // GOO-910: ties come back in one order every time.
      ['order', ['id', { ascending: true }]],
      ['limit', [200]],
    ]);
    expect(parts).toEqual([
      expect.objectContaining({ id: 'p1', name: 'Critic', roleCategory: 'manager', frequency: 4, color: '#aa0000' }),
    ]);
  });

  it('honours a caller-supplied limit', async () => {
    mockFake.on(table('parts'), { data: [], error: null });
    await loadParts(5);
    expect(opArgs(fromCalls('parts')[0], 'limit')).toEqual([5]);
  });

  it('throws the PostgREST error with its code and hint', async () => {
    mockFake.on(table('parts'), { data: null, error: RLS_DENIED });
    await expect(loadParts()).rejects.toThrow(
      'permission denied for table insights [code=42501 hint=check the policy]',
    );
  });
});

describe('loadMentions', () => {
  it('asks for the most frequent 200 persons and maps them to mentions', async () => {
    mockFake.on(table('persons'), { data: [personRow], error: null });

    const mentions = await loadMentions();

    expect(fromCalls('persons')[0].ops).toEqual([
      ['select', [PERSON_COLUMNS]],
      ['order', ['frequency', { ascending: false }]],
      // GOO-910: ties come back in one order every time.
      ['order', ['id', { ascending: true }]],
      ['limit', [200]],
    ]);
    expect(mentions).toEqual([
      expect.objectContaining({ id: 'm1', name: 'Cora', type: 'person', relationship: 'sister' }),
    ]);
  });

  it('honours a caller-supplied limit', async () => {
    mockFake.on(table('persons'), { data: [], error: null });
    await loadMentions(7);
    expect(opArgs(fromCalls('persons')[0], 'limit')).toEqual([7]);
  });

  it('throws when the read fails', async () => {
    mockFake.on(table('persons'), { data: null, error: { message: 'boom' } });
    await expect(loadMentions()).rejects.toThrow('boom');
  });

  // goodparts-5z5 / GOODPARTS-ANDROID-K: an empty response body comes back as an error with
  // every field empty; the rejection must still say something, with the HTTP status.
  it('names an all-empty Postgrest error, with the response status', async () => {
    mockFake.on(table('persons'), { data: null, error: { message: '' }, status: 503 });
    await expect(loadMentions()).rejects.toThrow('empty Postgrest error [status=503]');
  });
});

describe('loadInsights', () => {
  it('filters expiry server-side so the limit counts active rows, newest first', async () => {
    mockFake.on(table('insights'), { data: [], error: null });

    await loadInsights();

    expect(fromCalls('insights')[0].ops).toEqual([
      ['select', [INSIGHT_SELECT]],
      ['or', [`expires_at.is.null,expires_at.gt.${NOW.toISOString()}`]],
      ['order', ['created_at', { ascending: false }]],
      ['limit', [20]],
    ]);
  });

  it('honours a caller-supplied limit', async () => {
    mockFake.on(table('insights'), { data: [], error: null });
    await loadInsights(3);
    expect(opArgs(fromCalls('insights')[0], 'limit')).toEqual([3]);
  });

  it('maps rows with their evidence and parts, and drops one that expired between query and render', async () => {
    mockFake.on(table('insights'), {
      data: [
        insightRow({
          insight_entries: [{ entries: { id: 'e1', title: 'Tuesday', summary: null, created_at: PAST } }],
          insight_parts: [{ parts: { id: 'p1', name: 'Critic', role_category: 'Manager' } }],
        }),
        insightRow({ id: 'i2', expires_at: PAST }),
        insightRow({ id: 'i3', expires_at: FUTURE }),
      ],
      error: null,
    });

    const insights = await loadInsights();

    expect(insights.map((i) => i.id)).toEqual(['i1', 'i3']);
    expect(insights[0]).toEqual(
      expect.objectContaining({
        detailBody: 'Longer read.',
        evidence: [expect.objectContaining({ id: 'e1', title: 'Tuesday' })],
        parts: [{ id: 'p1', name: 'Critic', roleCategory: 'manager' }],
      }),
    );
  });

  it('retries without detail_body while the app is ahead of the migration that adds it', async () => {
    mockFake.once(table('insights'), { data: null, error: MISSING_DETAIL });
    mockFake.once(table('insights'), { data: [insightRow({ detail_body: undefined })], error: null });

    const insights = await loadInsights();

    expect(selects('insights')).toEqual([INSIGHT_SELECT, LEGACY_INSIGHT_SELECT]);
    expect(insights).toEqual([expect.objectContaining({ id: 'i1', detailBody: undefined })]);
  });

  it('drops the evidence join when the join table is not deployed, keeping the full columns', async () => {
    mockFake.once(table('insights'), { data: null, error: MISSING_EMBED });
    mockFake.once(table('insights'), { data: [insightRow()], error: null });

    const insights = await loadInsights();

    expect(selects('insights')).toEqual([INSIGHT_SELECT, INSIGHT_COLUMNS]);
    expect(insights).toEqual([expect.objectContaining({ id: 'i1', evidence: [], parts: [] })]);
  });

  it('falls back to the legacy columns without any join when both are missing', async () => {
    mockFake.once(table('insights'), { data: null, error: MISSING_DETAIL });
    mockFake.once(table('insights'), { data: null, error: MISSING_EMBED });
    mockFake.once(table('insights'), { data: [insightRow({ detail_body: undefined })], error: null });

    const insights = await loadInsights();

    expect(selects('insights')).toEqual([INSIGHT_SELECT, LEGACY_INSIGHT_SELECT, LEGACY_INSIGHT_COLUMNS]);
    expect(insights).toHaveLength(1);
  });

  it('surfaces any other error instead of retrying into partial data', async () => {
    mockFake.on(table('insights'), { data: null, error: RLS_DENIED });

    await expect(loadInsights()).rejects.toThrow('permission denied');
    expect(selects('insights')).toEqual([INSIGHT_SELECT]);
  });

  it('surfaces an error the legacy retry itself returns', async () => {
    mockFake.once(table('insights'), { data: null, error: MISSING_DETAIL });
    mockFake.once(table('insights'), { data: null, error: RLS_DENIED });

    await expect(loadInsights()).rejects.toThrow('permission denied');
    expect(selects('insights')).toEqual([INSIGHT_SELECT, LEGACY_INSIGHT_SELECT]);
  });
});

describe('loadInsight', () => {
  it('reads one insight by id and maps it', async () => {
    mockFake.on(table('insights'), { data: insightRow({ id: 'i9' }), error: null });

    const insight = await loadInsight('i9');

    expect(fromCalls('insights')[0].ops).toEqual([
      ['select', [INSIGHT_SELECT]],
      ['eq', ['id', 'i9']],
      ['maybeSingle', []],
    ]);
    expect(insight).toEqual(expect.objectContaining({ id: 'i9', title: 'Evenings' }));
  });

  it('returns null when no row matches', async () => {
    mockFake.on(table('insights'), { data: null, error: null });
    await expect(loadInsight('gone')).resolves.toBeNull();
  });

  it('returns null for an expired insight, which must not be shown', async () => {
    mockFake.on(table('insights'), { data: insightRow({ expires_at: PAST }), error: null });
    await expect(loadInsight('i1')).resolves.toBeNull();
  });

  it('retries without detail_body, then without the join, when the schema is behind', async () => {
    mockFake.once(table('insights'), { data: null, error: MISSING_DETAIL });
    mockFake.once(table('insights'), { data: null, error: MISSING_EMBED });
    mockFake.once(table('insights'), { data: insightRow({ detail_body: undefined }), error: null });

    const insight = await loadInsight('i1');

    expect(selects('insights')).toEqual([INSIGHT_SELECT, LEGACY_INSIGHT_SELECT, LEGACY_INSIGHT_COLUMNS]);
    expect(insight).toEqual(expect.objectContaining({ id: 'i1' }));
  });

  it('keeps the full columns when only the join is missing', async () => {
    mockFake.once(table('insights'), { data: null, error: MISSING_EMBED });
    mockFake.once(table('insights'), { data: insightRow(), error: null });

    await loadInsight('i1');

    expect(selects('insights')).toEqual([INSIGHT_SELECT, INSIGHT_COLUMNS]);
  });

  it('throws any other error', async () => {
    mockFake.on(table('insights'), { data: null, error: RLS_DENIED });
    await expect(loadInsight('i1')).rejects.toThrow('permission denied');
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

describe('loadEntryParts', () => {
  it('reads the entry_parts rows for one entry', async () => {
    mockFake.on(table('entry_parts'), { data: [], error: null });

    await loadEntryParts('e1');

    expect(fromCalls('entry_parts')[0].ops).toEqual([
      ['select', ['part_id,name,role_category,quote,sentiment']],
      ['eq', ['entry_id', 'e1']],
    ]);
  });

  it('drops unresolved parts rather than fabricating an id, and normalises the rest', async () => {
    mockFake.on(table('entry_parts'), {
      data: [
        { part_id: 'p1', name: 'Critic', role_category: 'Manager', quote: 'not again', sentiment: -0.4 },
        { part_id: null, name: 'Ghost', role_category: 'Exile', quote: null, sentiment: null },
        { part_id: 'p2', name: 'Kid', role_category: '', quote: undefined, sentiment: '0.3' },
      ],
      error: null,
    });

    await expect(loadEntryParts('e1')).resolves.toEqual([
      { partId: 'p1', name: 'Critic', roleCategory: 'manager', quote: 'not again', sentiment: -0.4 },
      { partId: 'p2', name: 'Kid', roleCategory: 'unknown', quote: null, sentiment: null },
    ]);
  });

  it('throws when the read fails', async () => {
    mockFake.on(table('entry_parts'), { data: null, error: { message: 'boom' } });
    await expect(loadEntryParts('e1')).rejects.toThrow('boom');
  });
});

// GOO-911: Home's entry completion card reads one entry's findings in one request.
describe('loadEntryFindings', () => {
  it('reads the entry with its parts, people and citing insights in one select', async () => {
    mockFake.on(table('entries'), { data: null, error: null });

    await expect(loadEntryFindings('e1')).resolves.toBeNull();

    expect(fromCalls('entries')[0].ops).toEqual([
      [
        'select',
        [
          'id,created_at,occurred_at,source,reflection,subject_kind,subject_id,'
            + 'entry_parts(part_id,parts(name,first_seen)),'
            + 'entry_persons(person_id,persons(name,first_mentioned)),'
            + 'insight_entries(insights(id,expires_at))',
        ],
      ],
      ['eq', ['id', 'e1']],
      ['maybeSingle', []],
    ]);
  });

  it('maps the row it gets back', async () => {
    mockFake.on(table('entries'), {
      data: {
        id: 'e1',
        created_at: '2026-09-24T11:00:00+00:00',
        reflection: null,
        subject_kind: null,
        subject_id: null,
        entry_parts: [{ part_id: 'p1', parts: { name: 'Critic', first_seen: '2026-09-24T11:00:00+00:00' } }],
        entry_persons: [],
        insight_entries: [{ insights: { id: 'i1', expires_at: FUTURE } }],
      },
      error: null,
    });

    const found = await loadEntryFindings('e1');

    expect(found).toMatchObject({
      entryId: 'e1',
      parts: [{ id: 'p1', name: 'Critic', firstSeenMs: Date.parse('2026-09-24T11:00:00Z') }],
      insightIds: ['i1'],
    });
  });

  it('throws when the read fails', async () => {
    mockFake.on(table('entries'), { data: null, error: RLS_DENIED });
    await expect(loadEntryFindings('e1')).rejects.toThrow('permission denied');
  });
});

describe('loadEntryPersons', () => {
  it('reads the joined person name alongside the row', async () => {
    mockFake.on(table('entry_persons'), { data: [], error: null });

    await loadEntryPersons('e1');

    expect(fromCalls('entry_persons')[0].ops).toEqual([
      ['select', ['person_id,name,context,persons(name)']],
      ['eq', ['entry_id', 'e1']],
    ]);
  });

  it('shows a rename made after analysis, whichever shape the embed comes back in (GOO-372)', async () => {
    mockFake.on(table('entry_persons'), {
      data: [
        { person_id: 'm1', name: 'Kora', context: 'called her', persons: { name: 'Cora' } },
        { person_id: 'm2', name: 'Bob', context: undefined, persons: [{ name: 'Robert' }] },
      ],
      error: null,
    });

    await expect(loadEntryPersons('e1')).resolves.toEqual([
      { personId: 'm1', name: 'Cora', context: 'called her' },
      { personId: 'm2', name: 'Robert', context: null },
    ]);
  });

  it("falls back to the row's own name for a mention never reconciled to a person", async () => {
    mockFake.on(table('entry_persons'), {
      data: [
        { person_id: null, name: 'The landlord', context: null, persons: null },
        { person_id: 'm3', name: 'Cleo', context: null, persons: [] },
        { person_id: 'm4', name: 'Dee', context: null, persons: { name: null } },
      ],
      error: null,
    });

    await expect(loadEntryPersons('e1')).resolves.toEqual([
      { personId: null, name: 'The landlord', context: null },
      { personId: 'm3', name: 'Cleo', context: null },
      { personId: 'm4', name: 'Dee', context: null },
    ]);
  });

  it('throws when the read fails', async () => {
    mockFake.on(table('entry_persons'), { data: null, error: { message: 'boom' } });
    await expect(loadEntryPersons('e1')).rejects.toThrow('boom');
  });
});

describe('loadPartAppearances', () => {
  const APPEARANCE_SELECT = 'entry_id,quote,sentiment,stance,created_at,entries!inner(source,occurred_at)';
  const importedRead = (call: FakeCall) =>
    table('entry_parts')(call) && call.ops.some(([method, args]) => method === 'eq' && args[0] === 'entries.source');
  const livedRead = (call: FakeCall) => table('entry_parts')(call) && !importedRead(call);
  const row = (entryId: string, createdAt: string | null, entries: Record<string, unknown> | null) => ({
    entry_id: entryId,
    quote: 'q',
    sentiment: null,
    stance: null,
    created_at: createdAt,
    entries,
  });

  it('asks for the newest 100 lived appearances and the 100 latest-written imports, undated rows last (GOO-784)', async () => {
    mockFake.on(table('entry_parts'), { data: [], error: null });

    await loadPartAppearances('p1');

    const [lived, imported] = fromCalls('entry_parts');
    expect(lived.ops).toEqual([
      ['select', [APPEARANCE_SELECT]],
      ['eq', ['part_id', 'p1']],
      ['neq', ['entries.source', 'import']],
      ['order', ['created_at', { ascending: false, nullsFirst: false }]],
      ['limit', [100]],
    ]);
    // An import is linked when it is kept, so its entry_parts.created_at is "today": it is ordered
    // by when the writing happened instead, before the limit, not after it.
    expect(imported.ops).toEqual([
      ['select', [APPEARANCE_SELECT]],
      ['eq', ['part_id', 'p1']],
      ['eq', ['entries.source', 'import']],
      ['order', ['entries(occurred_at)', { ascending: false, nullsFirst: false }]],
      ['limit', [100]],
    ]);
  });

  it('honours a caller-supplied limit on both reads and on the merged list', async () => {
    mockFake.on(livedRead, {
      data: [row('t1', '2026-09-03T00:00:00Z', { source: 'take' }), row('t2', '2026-09-02T00:00:00Z', { source: 'take' })],
      error: null,
    });
    mockFake.on(importedRead, { data: [row('i1', PAST, { source: 'import', occurred_at: '2026-09-04T00:00:00Z' })], error: null });

    const appearances = await loadPartAppearances('p1', 2);

    for (const call of fromCalls('entry_parts')) expect(opArgs(call, 'limit')).toEqual([2]);
    expect(appearances.map((a) => a.entryId)).toEqual(['i1', 't1']);
  });

  it('keeps newer lived appearances when a part has more kept imports than the limit (GOO-784)', async () => {
    // 100 imports kept today, all written years ago, against two takes from last month: the takes
    // are the newest writing, so they lead, and the oldest imports are what the limit cuts.
    const kept = Array.from({ length: 100 }, (_, i) =>
      row(`i${i}`, NOW.toISOString(), { source: 'import', occurred_at: `20${String(19 - Math.floor(i / 12)).padStart(2, '0')}-01-01T00:00:00Z` }),
    );
    mockFake.on(livedRead, {
      data: [row('t1', '2026-09-03T00:00:00Z', { source: 'take' }), row('t2', '2026-09-02T00:00:00Z', { source: 'take' })],
      error: null,
    });
    mockFake.on(importedRead, { data: kept, error: null });

    const appearances = await loadPartAppearances('p1');

    expect(appearances).toHaveLength(100);
    expect(appearances.slice(0, 2).map((a) => a.entryId)).toEqual(['t1', 't2']);
    expect(appearances.map((a) => a.entryId)).not.toContain('i99');
  });

  it('carries stance raw and uncoerced, and drops rows with no entry (GOO-377)', async () => {
    mockFake.on(livedRead, {
      data: [
        { entry_id: 'e1', quote: 'stop', sentiment: 0.2, stance: 'curious', created_at: PAST },
        { entry_id: 'e2', quote: undefined, sentiment: null, stance: 'not-a-known-stance', created_at: undefined },
        { entry_id: 'e3', quote: null, sentiment: 'x', stance: null, created_at: null },
        { entry_id: null, quote: 'orphan', sentiment: 1, stance: 'curious', created_at: PAST },
      ],
      error: null,
    });
    mockFake.on(importedRead, { data: [], error: null });

    await expect(loadPartAppearances('p1')).resolves.toEqual([
      { entryId: 'e1', quote: 'stop', sentiment: 0.2, stance: 'curious', createdAt: PAST },
      { entryId: 'e2', quote: null, sentiment: null, stance: 'not-a-known-stance', createdAt: null },
      { entryId: 'e3', quote: null, sentiment: null, stance: null, createdAt: null },
    ]);
  });

  it('carries the entry’s provenance when it has one (GOO-784, GOO-621)', async () => {
    mockFake.on(livedRead, { data: [row('e3', PAST, null)], error: null });
    mockFake.on(importedRead, {
      data: [
        row('e1', PAST, { source: 'import', occurred_at: '2019-03-04T00:00:00Z' }),
        row('e2', PAST, { source: 'import', occurred_at: null }),
      ],
      error: null,
    });

    await expect(loadPartAppearances('p1')).resolves.toEqual([
      { entryId: 'e3', quote: 'q', sentiment: null, stance: null, createdAt: PAST },
      { entryId: 'e1', quote: 'q', sentiment: null, stance: null, createdAt: PAST, source: 'import', occurredAt: '2019-03-04T00:00:00Z' },
      { entryId: 'e2', quote: 'q', sentiment: null, stance: null, createdAt: PAST, source: 'import' },
    ]);
  });

  it('throws when either read fails', async () => {
    mockFake.on(livedRead, { data: null, error: { message: 'boom' } });
    mockFake.on(importedRead, { data: [], error: null });
    await expect(loadPartAppearances('p1')).rejects.toThrow('boom');
  });

  it('throws when the imports read fails', async () => {
    mockFake.on(livedRead, { data: [], error: null });
    mockFake.on(importedRead, { data: null, error: { message: 'imports boom' } });
    await expect(loadPartAppearances('p1')).rejects.toThrow('imports boom');
  });
});

describe('loadPart', () => {
  it('reads one part by id', async () => {
    mockFake.on(table('parts'), { data: partRow, error: null });

    const part = await loadPart('p1');

    expect(fromCalls('parts')[0].ops).toEqual([
      ['select', [PART_COLUMNS]],
      ['eq', ['id', 'p1']],
      ['maybeSingle', []],
    ]);
    expect(part).toEqual(expect.objectContaining({ id: 'p1', roleCategory: 'manager' }));
  });

  it('returns null when the part does not exist', async () => {
    mockFake.on(table('parts'), { data: null, error: null });
    await expect(loadPart('gone')).resolves.toBeNull();
  });

  it('throws when the read fails', async () => {
    mockFake.on(table('parts'), { data: null, error: { message: 'boom' } });
    await expect(loadPart('p1')).rejects.toThrow('boom');
  });
});

describe('loadMentionAppearances', () => {
  it('asks for the newest 100 appearances of the person with undated rows last', async () => {
    mockFake.on(table('entry_persons'), { data: [], error: null });

    await loadMentionAppearances('m1');

    expect(fromCalls('entry_persons')[0].ops).toEqual([
      ['select', ['entry_id,context,created_at']],
      ['eq', ['person_id', 'm1']],
      ['order', ['created_at', { ascending: false, nullsFirst: false }]],
      ['limit', [100]],
    ]);
  });

  it('honours a caller-supplied limit', async () => {
    mockFake.on(table('entry_persons'), { data: [], error: null });
    await loadMentionAppearances('m1', 4);
    expect(opArgs(fromCalls('entry_persons')[0], 'limit')).toEqual([4]);
  });

  it('drops rows with no entry and normalises missing fields to null', async () => {
    mockFake.on(table('entry_persons'), {
      data: [
        { entry_id: 'e1', context: 'dinner', created_at: PAST },
        { entry_id: 'e2', context: undefined, created_at: undefined },
        { entry_id: null, context: 'orphan', created_at: PAST },
      ],
      error: null,
    });

    await expect(loadMentionAppearances('m1')).resolves.toEqual([
      { entryId: 'e1', context: 'dinner', createdAt: PAST },
      { entryId: 'e2', context: null, createdAt: null },
    ]);
  });

  it('throws when the read fails', async () => {
    mockFake.on(table('entry_persons'), { data: null, error: { message: 'boom' } });
    await expect(loadMentionAppearances('m1')).rejects.toThrow('boom');
  });
});

describe('loadMention', () => {
  it('reads one person by id', async () => {
    mockFake.on(table('persons'), { data: { ...personRow, kind: 'pet' }, error: null });

    const mention = await loadMention('m1');

    expect(fromCalls('persons')[0].ops).toEqual([
      ['select', [PERSON_COLUMNS]],
      ['eq', ['id', 'm1']],
      ['maybeSingle', []],
    ]);
    expect(mention).toEqual(expect.objectContaining({ id: 'm1', type: 'pet' }));
  });

  it('returns null when the person does not exist', async () => {
    mockFake.on(table('persons'), { data: null, error: null });
    await expect(loadMention('gone')).resolves.toBeNull();
  });

  it('throws when the read fails', async () => {
    mockFake.on(table('persons'), { data: null, error: { message: 'boom' } });
    await expect(loadMention('m1')).rejects.toThrow('boom');
  });
});

describe('loadRelatedParts (GOO-307)', () => {
  const rpcCall = () => mockFake.calls.find(rpc('related_parts_for_mention'));

  it('leaves the limit to the server default when none is given', async () => {
    mockFake.on(rpc('related_parts_for_mention'), { data: [], error: null });

    await loadRelatedParts('m1');

    expect(rpcCall()?.args).toEqual([{ p_person_id: 'm1' }]);
  });

  it('passes a caller-supplied limit, including zero', async () => {
    mockFake.on(rpc('related_parts_for_mention'), { data: [], error: null });

    await loadRelatedParts('m1', 0);

    expect(rpcCall()?.args).toEqual([{ p_person_id: 'm1', p_limit: 0 }]);
  });

  it('normalises the response defensively and drops rows without an id or name', async () => {
    mockFake.on(rpc('related_parts_for_mention'), {
      data: [
        { part_id: 'p1', name: 'Critic', role_category: 'Manager', color: '#aa0000', co_occurrences: 5 },
        { part_id: 'p2', name: 'Kid', role_category: 42, color: 7, co_occurrences: '3' },
        { part_id: 9, name: 'No id' },
        { part_id: 'p3', name: null },
        null,
        'garbage',
      ],
      error: null,
    });

    await expect(loadRelatedParts('m1')).resolves.toEqual([
      { id: 'p1', name: 'Critic', roleCategory: 'manager', color: '#aa0000', coOccurrences: 5 },
      { id: 'p2', name: 'Kid', roleCategory: 'unknown', color: null, coOccurrences: 0 },
    ]);
  });

  it('treats a non-array response as no related parts', async () => {
    mockFake.on(rpc('related_parts_for_mention'), { data: { part_id: 'p1' }, error: null });
    await expect(loadRelatedParts('m1')).resolves.toEqual([]);
  });

  it('throws when the RPC fails', async () => {
    mockFake.on(rpc('related_parts_for_mention'), { data: null, error: { message: 'boom', code: 'PGRST202' } });
    await expect(loadRelatedParts('m1')).rejects.toThrow('boom [code=PGRST202]');
  });
});
