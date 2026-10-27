/**
 * The server reads behind the review after a single-entry delete (GOO-1041). Only the Supabase
 * edge and the vault are faked; the error mapping and the session pin run for real. The names,
 * aliases and description flag come from the vault's /review-facts (GOO-1034), never a select.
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
const mockVaultGet = jest.fn();
jest.mock('../../vault/vaultClient', () => ({ vaultGet: (...args: unknown[]) => mockVaultGet(...args) }));

import { readEntryDeleteReviewFacts, readRemainingLibraryRows } from '../entryDeleteReviewReads';

const DENIED = { message: 'denied', code: '42501' };

/** A head count on `name` for one id. */
const countOf = (name: string, column: string, id: string) => (call: FakeCall) =>
  table(name)(call) && opArgs(call, 'eq')?.[0] === column && opArgs(call, 'eq')?.[1] === id;
/** A part_relationships select filtered on one side. */
const relationshipsBy = (side: 'source_part_id' | 'target_part_id') => (call: FakeCall) =>
  table('part_relationships')(call) && opArgs(call, 'in')?.[0] === side;

const PART_FACTS = [
  {
    id: 'p1',
    name: 'The Planner',
    has_description: true,
    description_set_by: 'model',
    description_model_written_at: '2026-10-10T12:00:00Z',
  },
  { id: 'p2', name: 'The Critic', has_description: false, description_set_by: null, description_model_written_at: null },
  { id: 'p3', name: 'The Worrier', has_description: false, description_set_by: 'user', description_model_written_at: null },
];
const PERSON_FACTS = [
  { id: 'm1', name: 'Rowan', kind: 'person', relationship_set_by: 'user', name_aliases: ['Ro'] },
  { id: 'm2', name: 'Sky', kind: null, relationship_set_by: null, name_aliases: null },
];

/** The vault's answer: whatever lists the test gives, empty otherwise. */
function vaultAnswers(facts: { parts?: unknown[]; persons?: unknown[] }) {
  mockVaultGet.mockResolvedValue({ parts: facts.parts ?? [], persons: facts.persons ?? [] });
}

function scriptParts(over: { counts?: Record<string, number> } = {}) {
  mockFake.on(relationshipsBy('source_part_id'), { data: [{ source_part_id: 'p2', target_part_id: 'p9' }] });
  mockFake.on(relationshipsBy('target_part_id'), { data: null });
  mockFake.on(table('part_suggestions'), { data: [{ resolved_part_id: 'p1' }] });
  const counts = { p1: 0, p2: 0, p3: 4, ...over.counts };
  for (const [id, count] of Object.entries(counts)) mockFake.on(countOf('entry_parts', 'part_id', id), { count });
}

function scriptPersons() {
  mockFake.on(countOf('entry_persons', 'person_id', 'm1'), { count: 0 });
  mockFake.on(countOf('entry_persons', 'person_id', 'm2'), { count: 2 });
}

beforeEach(() => {
  mockFake.reset();
  mockUid = 'u1';
  mockVaultGet.mockReset();
  vaultAnswers({ parts: PART_FACTS, persons: PERSON_FACTS });
});

afterEach(() => {
  // The content tables are never selected: the vault answers for them.
  expect(mockFake.calls.filter((c) => table('parts')(c) || table('persons')(c))).toEqual([]);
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

    expect(mockVaultGet).toHaveBeenCalledTimes(1);
    expect(mockVaultGet).toHaveBeenCalledWith('/review-facts', { part_ids: 'p1,p2,p3', person_ids: 'm1,m2' });
    const source = mockFake.calls.find(relationshipsBy('source_part_id'))!;
    expect(opArgs(source, 'not')).toEqual(['user_verdict', 'is', null]);
    const target = mockFake.calls.find(relationshipsBy('target_part_id'))!;
    expect(opArgs(target, 'in')).toEqual(['target_part_id', ['p1', 'p2', 'p3']]);
    expect(opArgs(mockFake.calls.find(table('part_suggestions'))!, 'in')).toEqual(['resolved_part_id', ['p1', 'p2', 'p3']]);
    const count = mockFake.calls.find(countOf('entry_parts', 'part_id', 'p1'))!;
    expect(opArgs(count, 'select')).toEqual(['part_id', { count: 'exact', head: true }]);
    expect(mockFake.calls.filter(table('entry_persons'))).toHaveLength(2);
  });

  it('sends nothing for an empty list', async () => {
    expect(await readEntryDeleteReviewFacts({ partIds: [], personIds: [] }, 'u1')).toEqual({ parts: [], persons: [] });
    expect(mockFake.calls).toEqual([]);
    expect(mockVaultGet).not.toHaveBeenCalled();
  });

  it('sends an empty list for the side with no candidates', async () => {
    vaultAnswers({ persons: [PERSON_FACTS[1]] });
    scriptPersons();
    await readEntryDeleteReviewFacts({ partIds: [], personIds: ['m2'] }, 'u1');
    expect(mockVaultGet).toHaveBeenCalledWith('/review-facts', { part_ids: '', person_ids: 'm2' });
  });

  it('leaves out a candidate the server no longer has', async () => {
    vaultAnswers({});
    mockFake.on(table('entry_persons'), { count: 0 });
    expect((await readEntryDeleteReviewFacts({ partIds: [], personIds: ['m1'] }, 'u1')).persons).toEqual([]);
  });

  it('refuses, sending nothing, when the session is another account', async () => {
    mockUid = 'u2';
    await expect(readEntryDeleteReviewFacts({ partIds: ['p1'], personIds: [] }, 'u1')).rejects.toThrow('session_mismatch');
    expect(mockFake.calls).toEqual([]);
    expect(mockVaultGet).not.toHaveBeenCalled();
  });

  it('reads under the session when the caller names no account', async () => {
    vaultAnswers({});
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

  it('fails whole when the vault read fails, as an unavailable vault does', async () => {
    mockVaultGet.mockRejectedValue(new Error('vault_unavailable [code=503 details=vault_reads]'));
    scriptParts();
    await expect(readEntryDeleteReviewFacts({ partIds: ['p1', 'p2', 'p3'], personIds: [] }, 'u1')).rejects.toThrow(
      'vault_unavailable',
    );
  });

  it.each([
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
    vaultAnswers({ persons: [{ id: 'm1', name: 'Rowan', kind: 'person', relationship_set_by: 'model', name_aliases: [] }] });
    mockFake.on(table('entry_persons'), { count: null });
    await expect(readEntryDeleteReviewFacts({ partIds: [], personIds: ['m1'] }, 'u1')).rejects.toThrow(
      'entry_persons returned no count',
    );
  });

  it('fails rather than reading zero for a row it did not ask about', async () => {
    vaultAnswers({ parts: [{ id: 'p7', name: 'The Stranger', has_description: false, description_set_by: 'model' }] });
    mockFake.on(table('entry_parts'), { count: 0 });
    await expect(readEntryDeleteReviewFacts({ partIds: ['p1'], personIds: [] }, 'u1')).rejects.toThrow(
      'A link count is missing',
    );
  });
});

describe('readRemainingLibraryRows', () => {
  // These select ids only, which hold no content.
  afterEach(() => mockFake.reset());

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
