import { rowToEntryFindings, timestampMs, type EntryFindingsRow } from '../entryFindingsMapper';

const NOW = new Date('2026-10-01T12:00:00.000Z');

const base: EntryFindingsRow = {
  id: 'e1',
  created_at: '2026-10-01T11:58:00.123456+00:00',
  occurred_at: null,
  source: 'take',
  reflection: null,
  subject_kind: null,
  subject_id: null,
};

describe('timestampMs', () => {
  it('reads a Postgres timestamp with microseconds at millisecond precision', () => {
    expect(timestampMs('2026-10-01T11:58:00.123456+00:00')).toBe(Date.parse('2026-10-01T11:58:00.123Z'));
  });

  it('reads an ISO timestamp as it is', () => {
    expect(timestampMs('2026-10-01T11:58:00.000Z')).toBe(Date.parse('2026-10-01T11:58:00.000Z'));
  });

  it('is null for a missing or unreadable value', () => {
    expect(timestampMs(null)).toBeNull();
    expect(timestampMs(undefined)).toBeNull();
    expect(timestampMs('not a date')).toBeNull();
  });
});

describe('rowToEntryFindings', () => {
  it('maps an entry with nothing found', () => {
    expect(rowToEntryFindings(base, NOW)).toEqual({
      entryId: 'e1',
      effectiveAtMs: Date.parse('2026-10-01T11:58:00.123Z'),
      reflection: null,
      subject: null,
      parts: [],
      people: [],
      insightIds: [],
      fromTake: true,
    });
  });

  it('dates the entry by when it happened, when an import says so (GOO-620)', () => {
    const found = rowToEntryFindings({ ...base, occurred_at: '2026-09-01T00:00:00.000Z' }, NOW);
    expect(found.effectiveAtMs).toBe(Date.parse('2026-09-01T00:00:00.000Z'));
  });

  it('is a take only when admitted as one and undated: an import or a dated entry is not', () => {
    expect(rowToEntryFindings({ ...base, source: undefined }, NOW).fromTake).toBe(true);
    expect(rowToEntryFindings({ ...base, source: 'import' }, NOW).fromTake).toBe(false);
    expect(rowToEntryFindings({ ...base, occurred_at: '2026-09-01T00:00:00.000Z' }, NOW).fromTake).toBe(false);
  });

  it('carries the subject only when both halves are present', () => {
    expect(rowToEntryFindings({ ...base, subject_kind: 'mention', subject_id: 'm1' }, NOW).subject)
      .toEqual({ kind: 'mention', id: 'm1' });
    expect(rowToEntryFindings({ ...base, subject_kind: 'part', subject_id: null }, NOW).subject).toBeNull();
  });

  it('keeps a non-empty reflection and drops a blank one', () => {
    expect(rowToEntryFindings({ ...base, reflection: 'You came back to rest.' }, NOW).reflection)
      .toBe('You came back to rest.');
    expect(rowToEntryFindings({ ...base, reflection: '   ' }, NOW).reflection).toBeNull();
  });

  it('reads parts and people in either embed shape, once each', () => {
    const found = rowToEntryFindings(
      {
        ...base,
        entry_parts: [
          { part_id: 'p1', parts: { name: 'Critic', first_seen: '2026-09-01T00:00:00+00:00' } },
          { part_id: 'p2', parts: [{ name: 'Helper', first_seen: null }] },
          { part_id: 'p1', parts: { name: 'Critic', first_seen: '2026-09-01T00:00:00+00:00' } },
        ],
        entry_persons: [
          { person_id: 'm1', persons: [{ name: 'Teddy', first_mentioned: '2026-10-01T11:58:00.123456+00:00' }] },
          { person_id: 'm2', persons: { name: 'Theodore', first_mentioned: null } },
        ],
      },
      NOW,
    );
    expect(found.parts).toEqual([
      { id: 'p1', name: 'Critic', firstSeenMs: Date.parse('2026-09-01T00:00:00Z') },
      { id: 'p2', name: 'Helper', firstSeenMs: null },
    ]);
    expect(found.people).toEqual([
      { id: 'm1', name: 'Teddy', firstSeenMs: Date.parse('2026-10-01T11:58:00.123Z') },
      { id: 'm2', name: 'Theodore', firstSeenMs: null },
    ]);
  });

  it('drops a link whose part or person is gone, or never resolved', () => {
    const found = rowToEntryFindings(
      {
        ...base,
        entry_parts: [
          { part_id: null, parts: null },
          { part_id: 'p1', parts: null },
          { part_id: 'p2', parts: [] },
          { part_id: 'p3', parts: { name: null, first_seen: null } },
        ],
        entry_persons: [{ person_id: null, persons: { name: 'Teddy', first_mentioned: null } }],
      },
      NOW,
    );
    expect(found.parts).toEqual([]);
    expect(found.people).toEqual([]);
  });

  it('treats missing embeds as nothing found', () => {
    const found = rowToEntryFindings({ ...base, entry_parts: null, entry_persons: null, insight_entries: null }, NOW);
    expect(found).toMatchObject({ parts: [], people: [], insightIds: [] });
  });

  it('keeps active insights once each and drops expired ones', () => {
    const found = rowToEntryFindings(
      {
        ...base,
        insight_entries: [
          { insights: { id: 'i1', expires_at: null } },
          { insights: [{ id: 'i2', expires_at: '2026-12-01T00:00:00Z' }] },
          { insights: { id: 'i3', expires_at: '2026-09-01T00:00:00Z' } },
          { insights: { id: 'i1', expires_at: null } },
          { insights: null },
        ],
      },
      NOW,
    );
    expect(found.insightIds).toEqual(['i1', 'i2']);
  });

  it('defaults the clock to now', () => {
    const found = rowToEntryFindings({ ...base, insight_entries: [{ insights: { id: 'i1', expires_at: '2999-01-01T00:00:00Z' } }] });
    expect(found.insightIds).toEqual(['i1']);
  });
});
