import { mapImportedEntries, mapPartSuggestions, mapSuggestionRun } from '../journalImportMapper';

describe('mapImportedEntries', () => {
  it('keeps well-formed rows and drops the rest', () => {
    expect(
      mapImportedEntries([
        { id: 'e1', status: 'enriched', created_at: '2026-10-01T00:00:00Z' },
        { id: 'e2', status: 'received', created_at: null },
        { id: 3, status: 'received' },
        { id: 'e4' },
        null,
      ]),
    ).toEqual([
      { id: 'e1', status: 'enriched', createdAtMs: Date.parse('2026-10-01T00:00:00Z') },
      { id: 'e2', status: 'received', createdAtMs: null },
    ]);
  });

  it('reads anything but an array as none', () => {
    expect(mapImportedEntries(null)).toEqual([]);
  });

  it('reads an unparseable timestamp as unknown', () => {
    expect(mapImportedEntries([{ id: 'e1', status: 'enriched', created_at: 'soon' }])[0].createdAtMs).toBeNull();
  });
});

describe('mapSuggestionRun', () => {
  const row = {
    run_id: 'r1',
    state: 'ready',
    entry_count: 3,
    open_count: 2,
    created_at: '2026-10-01T00:00:00Z',
    dismissed_at: null,
  };

  it('maps the newest run', () => {
    expect(mapSuggestionRun([row])).toEqual({
      runId: 'r1',
      state: 'ready',
      entryCount: 3,
      openCount: 2,
      createdAtMs: Date.parse('2026-10-01T00:00:00Z'),
      dismissed: false,
    });
    expect(mapSuggestionRun([{ ...row, dismissed_at: '2026-10-02T00:00:00Z', open_count: null, created_at: null }])).toMatchObject({
      dismissed: true,
      openCount: 0,
      createdAtMs: null,
    });
  });

  it('reads an unknown state as pending, and no run or a malformed one as none', () => {
    expect(mapSuggestionRun([{ ...row, state: 'later' }])?.state).toBe('pending');
    expect(mapSuggestionRun([])).toBeNull();
    expect(mapSuggestionRun(null)).toBeNull();
    expect(mapSuggestionRun([{ ...row, run_id: 7 }])).toBeNull();
    expect(mapSuggestionRun([{ ...row, entry_count: 'x' }])?.entryCount).toBe(0);
  });
});

describe('mapPartSuggestions', () => {
  const row = {
    id: 's1',
    run_id: 'r1',
    name: 'The Planner',
    role_category: 'MANAGER',
    description: 'Keeps the days tidy.',
    evidence: [{ entry_id: 'e1', quote: 'synthetic quote' }, { entry_id: 'e2', quote: null }],
    existing_part_id: null,
  };

  it('maps a suggestion with its evidence count and first quote', () => {
    expect(mapPartSuggestions([row])).toEqual([
      {
        id: 's1',
        runId: 'r1',
        name: 'The Planner',
        roleCategory: 'manager',
        description: 'Keeps the days tidy.',
        evidenceCount: 2,
        firstQuote: 'synthetic quote',
        existingPartId: null,
      },
    ]);
  });

  it('tolerates missing optional fields and drops rows without an id or name', () => {
    expect(
      mapPartSuggestions([
        { id: 's2', run_id: 'r1', name: 'Critic', role_category: null, description: 5, evidence: 'x', existing_part_id: 'p1' },
        { id: 's3', run_id: 'r1', name: 'Quiet', evidence: [null, { quote: 4 }, { quote: '' }] },
        { id: 's4', run_id: 'r1' },
        { name: 'No id' },
        'junk',
      ]),
    ).toEqual([
      { id: 's2', runId: 'r1', name: 'Critic', roleCategory: 'unknown', description: null, evidenceCount: 0, firstQuote: null, existingPartId: 'p1' },
      { id: 's3', runId: 'r1', name: 'Quiet', roleCategory: 'unknown', description: null, evidenceCount: 3, firstQuote: null, existingPartId: null },
    ]);
    expect(mapPartSuggestions(undefined)).toEqual([]);
  });
});
