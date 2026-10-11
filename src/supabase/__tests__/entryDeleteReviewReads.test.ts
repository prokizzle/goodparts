/**
 * The server reads behind the review after a single-entry delete (GOO-1041). Only the Supabase
 * edge is faked; the error mapping and the session pin run for real.
 */
import { createFakeSupabase, opArgs, table, type FakeCall } from './fakeSupabaseClient';

const mockFake = createFakeSupabase();
let mockUid = 'u1';
jest.mock('../config', () => ({
  get supabase() {
    return mockFake.client;
  },
  requireSupabaseSession: () => mockFake.requireSession().then(() => mockUid),
}));

import { readEntryDeleteReviewFacts, readRemainingLibraryRows } from '../entryDeleteReviewReads';

const DENIED = { message: 'denied', code: '42501' };

/** A head count on `name` for one id. */
const countOf = (name: string, column: string, id: string) => (call: FakeCall) =>
  table(name)(call) && opArgs(call, 'eq')?.[0] === column && opArgs(call, 'eq')?.[1] === id;
/** A part_relationships select filtered on one side. */
const relationshipsBy = (side: 'source_part_id' | 'target_part_id') => (call: FakeCall) =>
  table('part_relationships')(call) && opArgs(call, 'in')?.[0] === side;

function scriptParts(over: { counts?: Record<string, number> } = {}) {
  mockFake.on(table('parts'), {
    data: [
      {
        id: 'p1',
        name: 'The Planner',
        description: 'Plans ahead.',
        description_set_by: 'model',
        description_model_written_at: '2026-10-10T12:00:00Z',
      },
      { id: 'p2', name: 'The Critic', description: null, description_set_by: null, description_model_written_at: null },
      { id: 'p3', name: 'The Worrier', description: '  ', description_set_by: 'user', description_model_written_at: null },
    ],
  });
  mockFake.on(relationshipsBy('source_part_id'), { data: [{ source_part_id: 'p2', target_part_id: 'p9' }] });
  mockFake.on(relationshipsBy('target_part_id'), { data: null });
  mockFake.on(table('part_suggestions'), { data: [{ resolved_part_id: 'p1' }] });
  const counts = { p1: 0, p2: 0, p3: 4, ...over.counts };
  for (const [id, count] of Object.entries(counts)) mockFake.on(countOf('entry_parts', 'part_id', id), { count });
}

function scriptPersons() {
  mockFake.on(table('persons'), {
    data: [
      { id: 'm1', name: 'Rowan', kind: 'person', relationship_set_by: 'user', name_aliases: ['Ro'] },
      { id: 'm2', name: 'Sky', kind: null, relationship_set_by: null, name_aliases: null },
    ],
  });
  mockFake.on(countOf('entry_persons', 'person_id', 'm1'), { count: 0 });
  mockFake.on(countOf('entry_persons', 'person_id', 'm2'), { count: 2 });
}

beforeEach(() => {
  mockFake.reset();
  mockUid = 'u1';
});

describe('readEntryDeleteReviewFacts', () => {
  it('reads each part, its links, verdicts and confirmations, and each person and their links', async () => {
    scriptParts();
    scriptPersons();

    const facts = await readEntryDeleteReviewFacts({ partIds: ['p1', 'p2', 'p3'], personIds: ['m1', 'm2'] }, 'u1');

    expect(facts).toEqual({
      parts: [
        {
          id: 'p1',
          name: 'The Planner',
          descriptionSetBy: 'model',
          hasDescription: true,
          descriptionModelWritten: true,
          linkCount: 0,
          hasUserVerdict: false,
          confirmedFromSuggestion: true,
        },
        {
          id: 'p2',
          name: 'The Critic',
          descriptionSetBy: null,
          hasDescription: false,
          descriptionModelWritten: false,
          linkCount: 0,
          hasUserVerdict: true,
          confirmedFromSuggestion: false,
        },
        {
          id: 'p3',
          name: 'The Worrier',
          descriptionSetBy: 'user',
          hasDescription: false,
          descriptionModelWritten: false,
          linkCount: 4,
          hasUserVerdict: false,
          confirmedFromSuggestion: false,
        },
      ],
      persons: [
        { id: 'm1', name: 'Rowan', kind: 'person', relationshipSetBy: 'user', nameAliases: ['Ro'], linkCount: 0 },
        { id: 'm2', name: 'Sky', kind: null, relationshipSetBy: null, nameAliases: [], linkCount: 2 },
      ],
    });
  });

  it('asks only for these ids, verdicts only where one is set, and counts without fetching rows', async () => {
    scriptParts();
    scriptPersons();
    await readEntryDeleteReviewFacts({ partIds: ['p1', 'p2', 'p3'], personIds: ['m1', 'm2'] }, 'u1');

    const parts = mockFake.calls.find(table('parts'))!;
    expect(opArgs(parts, 'select')).toEqual(['id,name,description,description_set_by,description_model_written_at']);
    expect(opArgs(parts, 'in')).toEqual(['id', ['p1', 'p2', 'p3']]);
    const source = mockFake.calls.find(relationshipsBy('source_part_id'))!;
    expect(opArgs(source, 'not')).toEqual(['user_verdict', 'is', null]);
    const target = mockFake.calls.find(relationshipsBy('target_part_id'))!;
    expect(opArgs(target, 'in')).toEqual(['target_part_id', ['p1', 'p2', 'p3']]);
    expect(opArgs(mockFake.calls.find(table('part_suggestions'))!, 'in')).toEqual(['resolved_part_id', ['p1', 'p2', 'p3']]);
    const count = mockFake.calls.find(countOf('entry_parts', 'part_id', 'p1'))!;
    expect(opArgs(count, 'select')).toEqual(['part_id', { count: 'exact', head: true }]);
    const persons = mockFake.calls.find(table('persons'))!;
    expect(opArgs(persons, 'select')).toEqual(['id,name,kind,relationship_set_by,name_aliases']);
    expect(mockFake.calls.filter(table('entry_persons'))).toHaveLength(2);
  });

  it('sends nothing for an empty list', async () => {
    expect(await readEntryDeleteReviewFacts({ partIds: [], personIds: [] }, 'u1')).toEqual({ parts: [], persons: [] });
    expect(mockFake.calls).toEqual([]);
  });

  it('leaves out a candidate the server no longer has', async () => {
    mockFake.on(table('persons'), { data: [] });
    mockFake.on(table('entry_persons'), { count: 0 });
    expect((await readEntryDeleteReviewFacts({ partIds: [], personIds: ['m1'] }, 'u1')).persons).toEqual([]);
  });

  it('refuses, sending nothing, when the session is another account', async () => {
    mockUid = 'u2';
    await expect(readEntryDeleteReviewFacts({ partIds: ['p1'], personIds: [] }, 'u1')).rejects.toThrow('session_mismatch');
    expect(mockFake.calls).toEqual([]);
  });

  it('reads under the session when the caller names no account', async () => {
    mockFake.on(table('persons'), { data: [] });
    mockFake.on(table('entry_persons'), { count: 0 });
    await expect(readEntryDeleteReviewFacts({ partIds: [], personIds: ['m1'] }, null)).resolves.toEqual({
      parts: [],
      persons: [],
    });
  });

  it('sends nothing when signed out', async () => {
    mockFake.failSession(new Error('Not signed in'));
    await expect(readEntryDeleteReviewFacts({ partIds: ['p1'], personIds: [] }, 'u1')).rejects.toThrow('Not signed in');
    expect(mockFake.calls).toEqual([]);
  });

  it.each([
    ['parts', table('parts')],
    ['relationships', relationshipsBy('target_part_id')],
    ['suggestions', table('part_suggestions')],
  ])('fails whole when the %s read fails', async (_label, match) => {
    mockFake.on(match, { error: DENIED });
    scriptParts();
    await expect(readEntryDeleteReviewFacts({ partIds: ['p1', 'p2', 'p3'], personIds: [] }, 'u1')).rejects.toThrow(
      'denied [code=42501]',
    );
  });

  it('fails whole when a link count fails', async () => {
    mockFake.on(countOf('entry_persons', 'person_id', 'm1'), { error: DENIED });
    scriptPersons();
    await expect(readEntryDeleteReviewFacts({ partIds: [], personIds: ['m1', 'm2'] }, 'u1')).rejects.toThrow(
      'denied [code=42501]',
    );
  });

  it('fails rather than reading zero when a count comes back without one', async () => {
    mockFake.on(table('persons'), { data: [{ id: 'm1', name: 'Rowan', kind: 'person', relationship_set_by: 'model', name_aliases: [] }] });
    mockFake.on(table('entry_persons'), { count: null });
    await expect(readEntryDeleteReviewFacts({ partIds: [], personIds: ['m1'] }, 'u1')).rejects.toThrow(
      'entry_persons returned no count',
    );
  });

  it('fails rather than reading zero for a row it did not ask about', async () => {
    mockFake.on(table('parts'), { data: [{ id: 'p7', name: 'The Stranger', description_set_by: 'model' }] });
    mockFake.on(table('entry_parts'), { count: 0 });
    await expect(readEntryDeleteReviewFacts({ partIds: ['p1'], personIds: [] }, 'u1')).rejects.toThrow(
      'A link count is missing',
    );
  });
});

describe('readRemainingLibraryRows', () => {
  it('answers which of the parts and people still exist', async () => {
    mockFake.on(table('parts'), { data: [{ id: 'p2' }] });
    mockFake.on(table('persons'), { data: null });

    expect(await readRemainingLibraryRows({ partIds: ['p1', 'p2'], personIds: ['m1'] }, 'u1')).toEqual({
      partIds: ['p2'],
      personIds: [],
    });
    expect(opArgs(mockFake.calls.find(table('parts'))!, 'in')).toEqual(['id', ['p1', 'p2']]);
    expect(opArgs(mockFake.calls.find(table('persons'))!, 'select')).toEqual(['id']);
  });

  it('sends nothing for an empty list', async () => {
    expect(await readRemainingLibraryRows({ partIds: [], personIds: [] }, 'u1')).toEqual({ partIds: [], personIds: [] });
    expect(mockFake.calls).toEqual([]);
  });

  it('refuses when the session is another account, and fails when the read does', async () => {
    mockUid = 'u2';
    await expect(readRemainingLibraryRows({ partIds: ['p1'], personIds: [] }, 'u1')).rejects.toThrow('session_mismatch');
    mockUid = 'u1';
    mockFake.on(table('persons'), { error: DENIED });
    await expect(readRemainingLibraryRows({ partIds: [], personIds: ['m1'] }, 'u1')).rejects.toThrow('denied [code=42501]');
  });
});
