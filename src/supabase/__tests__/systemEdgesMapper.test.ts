import { mapSystemEdges } from '../systemEdgesMapper';

const candidate = (overrides: Record<string, unknown> = {}) => ({
  relationship_id: 'edge-1', relationship_type: 'supportive', user_verdict: null, user_verdict_type: null,
  source_part_id: 'part-a', source_name: 'The Guard', source_role: 'MANAGER',
  source_description: 'Keeps watch.', source_summary: null, source_name_aliases: [], source_beliefs: [], source_triggers: [],
  target_part_id: 'part-b', target_name: 'The Small One', target_role: 'EXILE',
  target_description: null, target_summary: null, target_name_aliases: [], target_beliefs: [], target_triggers: [],
  strength: 0.99, evidence: [
    { entryId: 'entry-1', createdAt: '2026-01-01T00:00:00Z', sourceKind: 'lived_take' },
    { entryId: 'entry-2', createdAt: '2026-01-02T00:00:00Z', sourceKind: 'other_seed' },
  ],
  ...overrides,
});

describe('mapSystemEdges', () => {
  it('returns only display fields for eligible edges', () => {
    expect(mapSystemEdges([candidate()])).toEqual([{
      id: 'edge-1', type: 'supportive',
      source: { id: 'part-a', name: 'The Guard', role: 'MANAGER' },
      target: { id: 'part-b', name: 'The Small One', role: 'EXILE' },
      entries: [
        { id: 'entry-1', createdAt: '2026-01-01T00:00:00Z' },
        { id: 'entry-2', createdAt: '2026-01-02T00:00:00Z' },
      ],
    }]);
  });

  it('fails closed for unexpected containers, rows, types, roles and evidence', () => {
    expect(mapSystemEdges(null)).toEqual([]);
    expect(mapSystemEdges([null, 'edge', candidate({ relationship_type: 'protective' }),
      candidate({ source_role: 'EXILE' }), candidate({ target_role: 'MANAGER' }),
      candidate({ source_role: 'UNKNOWN', target_role: 'UNKNOWN' }),
      candidate({ evidence: null })])).toEqual([]);
  });

  it('requires distinct owned-source classes and respects confirmation floors', () => {
    const one = [{ entryId: 'entry-1', createdAt: 'now', sourceKind: 'lived_take' }];
    expect(mapSystemEdges([candidate({ evidence: one })])).toEqual([]);
    expect(mapSystemEdges([candidate({ user_verdict: 'confirmed', user_verdict_type: 'supportive', evidence: one })])).toHaveLength(1);
    expect(mapSystemEdges([candidate({ user_verdict: 'dismissed', user_verdict_type: 'supportive' })])).toEqual([]);
    expect(mapSystemEdges([candidate({ evidence: [
      ...one, { entryId: 'entry-1', createdAt: 'now', sourceKind: 'other_seed' },
    ] })])).toEqual([]);
    expect(mapSystemEdges([candidate({ evidence: [
      ...one, { entryId: 'entry-2', createdAt: 'now', sourceKind: 'journal_export' },
    ] })])).toEqual([]);
  });

  it('requires one extra source for an unknown role, even when confirmed', () => {
    const unknown = candidate({ source_role: 'unknown', user_verdict: 'confirmed', user_verdict_type: 'supportive' });
    expect(mapSystemEdges([candidate({ ...unknown, evidence: [
      { entryId: '1', sourceKind: 'lived_take' },
    ] })])).toEqual([]);
    expect(mapSystemEdges([candidate({ ...unknown, evidence: [
      { entryId: '1', sourceKind: 'lived_take' }, { entryId: '2', sourceKind: 'other_seed' },
    ] })])).toHaveLength(1);
  });

  it('never shows a Self endpoint', () => {
    expect(mapSystemEdges([candidate({ source_name: 'The Self' })])).toEqual([]);
    expect(mapSystemEdges([candidate({ target_name: 'Self.' })])).toEqual([]);
  });

  it('hides crisis-adjacent part content from every display edge', () => {
    expect(mapSystemEdges([candidate({ source_name: 'The Self-Harm Urge' })])).toEqual([]);
    expect(mapSystemEdges([candidate({ target_beliefs: ['She cuts herself'] })])).toEqual([]);
    expect(mapSystemEdges([candidate({ source_name_aliases: ['the blade'] })])).toEqual([]);
    expect(mapSystemEdges([candidate({ source_name: 'The Cutter' })])).toEqual([]);
    expect(mapSystemEdges([candidate({ target_description: "Wants to kill herself" })])).toEqual([]);
    expect(mapSystemEdges([candidate({ target_summary: "Doesn't want to live" })])).toEqual([]);
    expect(mapSystemEdges([candidate({ target_description: 'Killing myself laughing' })])).toHaveLength(1);
  });

  it('ignores malformed optional part text fields', () => {
    expect(mapSystemEdges([candidate({
      source_name_aliases: 'not-an-array', source_beliefs: [null, 3], target_triggers: {},
    })])).toHaveLength(1);
  });

  describe('polarized pairs (GOO-955)', () => {
    const pair = (overrides: Record<string, unknown> = {}) => candidate({
      relationship_type: 'polarized', target_part_id: 'part-c', target_name: 'The Risk Taker', target_role: 'FIREFIGHTER',
      ...overrides,
    });

    it('maps a protector pair with its type', () => {
      expect(mapSystemEdges([pair()])).toEqual([expect.objectContaining({
        id: 'edge-1', type: 'polarized',
        source: { id: 'part-a', name: 'The Guard', role: 'MANAGER' },
        target: { id: 'part-c', name: 'The Risk Taker', role: 'FIREFIGHTER' },
      })]);
    });

    it('never pairs an exile or a Self, and needs a known side', () => {
      expect(mapSystemEdges([
        pair({ target_role: 'EXILE' }), pair({ source_role: 'EXILE' }), pair({ target_role: 'SELF' }),
        pair({ source_role: 'UNKNOWN', target_role: 'UNKNOWN' }),
      ])).toEqual([]);
    });

    it('applies the same evidence floors and verdicts as supportive', () => {
      const one = [{ entryId: 'entry-1', createdAt: 'now', sourceKind: 'lived_take' }];
      expect(mapSystemEdges([pair({ evidence: one })])).toEqual([]);
      expect(mapSystemEdges([pair({ evidence: one, user_verdict: 'confirmed', user_verdict_type: 'polarized' })])).toHaveLength(1);
      expect(mapSystemEdges([pair({ user_verdict: 'dismissed', user_verdict_type: 'polarized' })])).toEqual([]);
      expect(mapSystemEdges([pair({ target_role: 'UNKNOWN' })])).toEqual([]);
    });
  });
});
