/**
 * The Ago card's read (GOO-766): finished entries written inside given ranges, apart from the
 * paged feed, which rarely holds an entry a month or a year old. Only the Supabase client is faked.
 */
import { createFakeSupabase, table, opArgs } from './fakeSupabaseClient';

jest.mock('@sentry/react-native', () => ({ addBreadcrumb: jest.fn() }));

const mockFake = createFakeSupabase();
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession().then(() => 'uid-live'),
}));

import { WRITTEN_IN_LIMIT, loadEntriesWrittenIn, writtenInFilter } from '../journalEntries';

const row = (id: string) => ({
  id,
  transcript: 'raw',
  cleaned_transcript: 'clean',
  status: 'enriched',
  analysis_error: null,
  title: 'Title',
  mood_primary: null,
  themes: null,
  summary: null,
  created_at: '2025-10-16T10:00:00Z',
  updated_at: null,
  entry_parts: [{ parts: { role_category: 'manager', name: 'the driver' } }],
});

const YEAR = { from: new Date('2025-10-07T00:00:00Z'), to: new Date('2025-10-20T00:00:00Z') };
const MONTH = { from: new Date('2026-09-07T00:00:00Z'), to: new Date('2026-09-20T00:00:00Z') };

beforeEach(() => mockFake.reset());

describe('writtenInFilter', () => {
  it('matches a take by created_at and an import by occurred_at, quoting the timestamps', () => {
    expect(writtenInFilter(YEAR)).toBe(
      'and(source.eq.take,created_at.gte."2025-10-07T00:00:00.000Z",created_at.lt."2025-10-20T00:00:00.000Z"),'
      + 'and(source.eq.import,occurred_at.gte."2025-10-07T00:00:00.000Z",occurred_at.lt."2025-10-20T00:00:00.000Z")',
    );
  });
});

/**
 * Just enough of PostgREST to run writtenInFilter, eq, order and limit over rows: the filter's own
 * `and(...)` clauses of `column.eq|gte|lt.value` conditions, values optionally double-quoted.
 */
function postgrest(rows: readonly Record<string, unknown>[], ops: [string, unknown[]][]) {
  const arg = (name: string) => ops.find(([m]) => m === name)?.[1];
  const clauses = [...String(arg('or')?.[0]).matchAll(/and\(([^()]*)\)/g)].map(([, body]) =>
    body.split(',').map((cond) => {
      const [, column, op, raw] = /^(\w+)\.(eq|gte|lt)\.(.+)$/.exec(cond)!;
      return { column, op, value: raw.replace(/^"|"$/g, '') };
    }));
  const holds = (row: Record<string, unknown>, { column, op, value }: { column: string; op: string; value: string }) => {
    const cell = row[column];
    if (cell === null || cell === undefined) return false;
    if (op === 'eq') return String(cell) === value;
    const [a, b] = [Date.parse(String(cell)), Date.parse(value)];
    return op === 'gte' ? a >= b : a < b;
  };
  const [eqColumn, eqValue] = arg('eq') as [string, string];
  const [limit] = arg('limit') as [number];
  return rows
    .filter((row) => row[eqColumn] === eqValue && clauses.some((all) => all.every((c) => holds(row, c))))
    .sort((a, b) => Date.parse(String(b.created_at)) - Date.parse(String(a.created_at)))
    .slice(0, limit);
}

describe('loadEntriesWrittenIn against a bulk import', () => {
  it('still reads the take when an import admitted inside the range holds more rows than the limit', async () => {
    // A journal export admitted on the take's anniversary week: every row is stamped at admission,
    // newer than the take, while its words were written years before.
    const imports = Array.from({ length: 200 }, (_, i) => ({
      ...row(`imp${i}`), source: 'import',
      created_at: '2025-10-15T09:00:00Z', occurred_at: '2019-03-01T00:00:00Z',
    }));
    const take = { ...row('take1'), source: 'take', created_at: '2025-10-12T10:00:00Z', occurred_at: null };
    mockFake.on(table('entries'), (call) => ({ data: postgrest([...imports, take], call.ops), error: null }));
    const entries = await loadEntriesWrittenIn([YEAR]);
    expect(entries.map((e) => e.id)).toEqual(['take1']);
  });

  it('reads an import by when it was written, not when it was admitted', async () => {
    const written = { ...row('imp1'), source: 'import', created_at: '2026-10-01T09:00:00Z', occurred_at: '2025-10-16T00:00:00Z' };
    mockFake.on(table('entries'), (call) => ({ data: postgrest([written], call.ops), error: null }));
    await expect(loadEntriesWrittenIn([YEAR])).resolves.toMatchObject([{ id: 'imp1' }]);
  });
});

describe('loadEntriesWrittenIn', () => {
  it('reads each range on its own, finished entries only, newest first, and maps the rows', async () => {
    mockFake.on(table('entries'), { data: [row('e1')], error: null });
    const entries = await loadEntriesWrittenIn([YEAR, MONTH]);
    expect(mockFake.calls).toHaveLength(2);
    expect(opArgs(mockFake.calls[0], 'or')).toEqual([writtenInFilter(YEAR)]);
    expect(opArgs(mockFake.calls[1], 'or')).toEqual([writtenInFilter(MONTH)]);
    for (const call of mockFake.calls) {
      expect(opArgs(call, 'eq')).toEqual(['status', 'enriched']);
      expect(opArgs(call, 'order')).toEqual(['created_at', { ascending: false }]);
      expect(opArgs(call, 'limit')).toEqual([WRITTEN_IN_LIMIT]);
    }
    // The same row from two ranges comes back once.
    expect(entries.map((e) => e.id)).toEqual(['e1']);
    expect(entries[0].parts).toEqual([{ name: 'the driver', roleCategory: 'manager' }]);
  });

  it('reads nothing for no ranges', async () => {
    await expect(loadEntriesWrittenIn([])).resolves.toEqual([]);
    expect(mockFake.calls).toHaveLength(0);
  });

  it('surfaces a read error', async () => {
    mockFake.on(table('entries'), { data: null, error: { message: 'timeout' } });
    await expect(loadEntriesWrittenIn([YEAR])).rejects.toThrow('timeout');
  });

  it('reads again without the letter columns while the database has none', async () => {
    mockFake.once(table('entries'), { data: null, error: { message: 'column entries.letter_kind does not exist', code: '42703' } });
    mockFake.on(table('entries'), { data: [row('e2')], error: null });
    await expect(loadEntriesWrittenIn([YEAR])).resolves.toMatchObject([{ id: 'e2' }]);
  });
});
