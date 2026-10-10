import {
  rowToEntry,
  rowToLetter,
  rowToPart,
  rowToMention,
  normalizeMentionKind,
  rowToInsight,
  isInsightActive,
  type EntryRow,
  type PartRow,
  type PersonRow,
  type InsightRow,
} from '../mappers';

const baseEntry: EntryRow = {
  id: 'e1',
  transcript: 'raw',
  cleaned_transcript: 'cleaned',
  status: 'enriched',
  analysis_error: null,
  title: 'A Tense Call',
  mood_primary: 'anxious',
  themes: ['work'],
  summary: 'a summary',
  created_at: '2026-06-21T00:00:00.000Z',
  updated_at: '2026-06-21T01:00:00.000Z',
};

describe('rowToLetter (GOO-787)', () => {
  it('reads each kind with its snapshot name and roster id', () => {
    expect(rowToLetter({ letter_kind: 'to_part', letter_part_id: 'p1', letter_addressee_name: 'The Critic' }))
      .toEqual({ kind: 'to_part', partId: 'p1', name: 'The Critic' });
    expect(rowToLetter({ letter_kind: 'to_person', letter_person_id: 'm1', letter_addressee_name: 'Maya' }))
      .toEqual({ kind: 'to_person', personId: 'm1', name: 'Maya' });
    expect(rowToLetter({ letter_kind: 'to_person', letter_addressee_name: 'Sam' })).toEqual({ kind: 'to_person', name: 'Sam' });
    expect(rowToLetter({ letter_kind: 'to_self_future', letter_part_id: null, letter_person_id: null, letter_addressee_name: null }))
      .toEqual({ kind: 'to_self_future' });
  });

  it('reads no letter from a plain take, a missing column or a kind this bundle does not know', () => {
    expect(rowToLetter({})).toBeUndefined();
    expect(rowToLetter({ letter_kind: null })).toBeUndefined();
    expect(rowToLetter({ letter_kind: 'to_the_moon', letter_addressee_name: 'Moon' })).toBeUndefined();
  });

  it('treats an empty name or id as absent', () => {
    expect(rowToLetter({ letter_kind: 'from_part', letter_part_id: '', letter_addressee_name: '' })).toEqual({ kind: 'from_part' });
  });
});

describe('rowToEntry', () => {
  // GOO-1040: a delete answered 'kept' leaves entries.deleting_at set; a read without the column
  // (an older database) carries no stamp, as does a null one.
  it('carries the submit keys only when set', () => {
    const keyed = rowToEntry({ ...baseEntry, client_submit_key: '3-1700', audio_object_key: 'u1/3-1700.wav' });
    expect(keyed).toMatchObject({ clientSubmitKey: '3-1700', audioObjectKey: 'u1/3-1700.wav' });
    const bare = rowToEntry({ ...baseEntry, client_submit_key: null, audio_object_key: '' });
    expect('clientSubmitKey' in bare).toBe(false);
    expect('audioObjectKey' in bare).toBe(false);
  });

  it('carries the delete stamp only when set', () => {
    expect(rowToEntry({ ...baseEntry, deleting_at: '2026-10-09T08:00:00.000Z' }).deletingAt).toEqual(
      new Date('2026-10-09T08:00:00.000Z'),
    );
    expect('deletingAt' in rowToEntry({ ...baseEntry, deleting_at: null })).toBe(false);
    expect('deletingAt' in rowToEntry(baseEntry)).toBe(false);
  });

  // GOO-1007: the Insights tab counts enriched takes by their effective day, as the worker does.
  it('carries the source and the occurred_at date, and only when set', () => {
    const entry = rowToEntry({ ...baseEntry, source: 'import', occurred_at: '2026-08-01T09:00:00.000Z' });
    expect(entry.source).toBe('import');
    expect(entry.occurredAt).toEqual(new Date('2026-08-01T09:00:00.000Z'));
    const take = rowToEntry({ ...baseEntry, source: 'take', occurred_at: null });
    expect(take.source).toBe('take');
    expect('occurredAt' in take).toBe(false);
    expect('source' in rowToEntry(baseEntry)).toBe(false);
    expect('occurredAt' in rowToEntry(baseEntry)).toBe(false);
  });

  // GOO-910: home retires the day's part or person card once an entry about it lands today.
  it('carries the subject an entry is about, both halves or none', () => {
    expect(rowToEntry({ ...baseEntry, subject_kind: 'mention', subject_id: 'm1' }).subject).toEqual({ kind: 'mention', id: 'm1' });
    expect(rowToEntry({ ...baseEntry, subject_kind: 'part', subject_id: 'p1' }).subject).toEqual({ kind: 'part', id: 'p1' });
    expect(rowToEntry({ ...baseEntry, subject_kind: 'entry', subject_id: 'e0' }).subject).toEqual({ kind: 'entry', id: 'e0' });
    expect('subject' in rowToEntry(baseEntry)).toBe(false);
    expect('subject' in rowToEntry({ ...baseEntry, subject_kind: 'part', subject_id: null })).toBe(false);
    expect('subject' in rowToEntry({ ...baseEntry, subject_kind: null, subject_id: 'p1' })).toBe(false);
    expect('subject' in rowToEntry({ ...baseEntry, subject_kind: 'constructor', subject_id: 'p1' })).toBe(false);
  });

  it('carries the letter only for a letter entry (GOO-787)', () => {
    expect(rowToEntry({ ...baseEntry, letter_kind: 'to_self_past' }).letter).toEqual({ kind: 'to_self_past' });
    expect('letter' in rowToEntry(baseEntry)).toBe(false);
  });

  it('prefers cleaned transcript and maps analysis + dates', () => {
    const e = rowToEntry(baseEntry);
    expect(e.transcript).toBe('cleaned');
    expect(e.status).toBe('enriched');
    expect(e.title).toBe('A Tense Call');
    expect(e.analysis).toEqual({ mood: { primary: 'anxious' }, themes: ['work'], summary: 'a summary' });
    expect(e.createdAt).toEqual(new Date('2026-06-21T00:00:00.000Z'));
    expect(e.updatedAt).toEqual(new Date('2026-06-21T01:00:00.000Z'));
  });

  // GOO-763: the entry's IFS reflection, written by the worker beside the neutral summary.
  it('maps the reflection into the analysis', () => {
    expect(rowToEntry({ ...baseEntry, reflection: 'It sounds like… What does it want for you?' }).analysis?.reflection)
      .toBe('It sounds like… What does it want for you?');
    expect(rowToEntry(baseEntry).analysis?.reflection).toBeUndefined();
  });

  it('keeps the analysis when a reflection is all there is', () => {
    const e = rowToEntry({ ...baseEntry, mood_primary: null, themes: [], summary: null, reflection: 'R?' });
    expect(e.analysis).toEqual({ mood: undefined, themes: [], summary: undefined, reflection: 'R?' });
  });

  it('falls back to raw transcript and defaults, omits analysis when empty', () => {
    const e = rowToEntry({
      ...baseEntry,
      cleaned_transcript: null,
      transcript: '',
      status: '',
      title: null,
      mood_primary: null,
      themes: [],
      summary: null,
      analysis_error: 'boom',
      created_at: null,
      updated_at: null,
    });
    expect(e.transcript).toBe('');
    expect(e.status).toBe('unknown');
    expect(e.title).toBeUndefined();
    expect(e.analysis).toBeUndefined();
    expect(e.analysisError).toBe('boom');
    expect(e.createdAt).toBeUndefined();
  });

  it('builds analysis with only mood, leaving themes/summary undefined', () => {
    const e = rowToEntry({ ...baseEntry, summary: null, themes: null });
    expect(e.analysis).toEqual({ mood: { primary: 'anxious' }, themes: undefined, summary: undefined });
  });

  it('builds analysis from summary alone (no mood); keeps an empty themes array', () => {
    const e = rowToEntry({ ...baseEntry, mood_primary: null, themes: [] });
    expect(e.analysis).toEqual({ mood: undefined, themes: [], summary: 'a summary' });
  });

  it('counts entry_parts links and maps their roles (lowercased) for the filter pills', () => {
    const e = rowToEntry({
      ...baseEntry,
      entry_parts: [
        { parts: { role_category: 'Manager', name: 'The Planner' } },
        { parts: { role_category: 'exile', name: 'Little One' } },
        { parts: null }, // orphaned link (part deleted, FK SET NULL) — counts, no role
      ],
    });
    expect(e.partsCount).toBe(3);
    expect(e.parts).toEqual([
      { name: 'The Planner', roleCategory: 'manager' },
      { name: 'Little One', roleCategory: 'exile' },
    ]);
  });

  it('defaults partsCount to 0 and omits parts when there are no links', () => {
    const e = rowToEntry(baseEntry);
    expect(e.partsCount).toBe(0);
    expect(e.parts).toBeUndefined();
  });

  it('still counts links but omits parts when every linked part was deleted', () => {
    const e = rowToEntry({ ...baseEntry, entry_parts: [{ parts: null }, { parts: null }] });
    expect(e.partsCount).toBe(2);
    expect(e.parts).toBeUndefined();
  });

  it('falls back to the "unknown" role when a linked part has an empty role_category', () => {
    const e = rowToEntry({ ...baseEntry, entry_parts: [{ parts: { role_category: '', name: 'X' } }] });
    expect(e.parts).toEqual([{ name: 'X', roleCategory: 'unknown' }]);
  });

  it('keeps a redacted (empty) cleaned_transcript instead of using the raw transcript', () => {
    expect(rowToEntry({ ...baseEntry, cleaned_transcript: '' }).transcript).toBe('');
  });
});

describe('rowToPart', () => {
  const base: PartRow = {
    id: 'p1',
    name: 'The Manager',
    canonical_name: 'the_manager',
    role_category: 'MANAGER',
    description: 'desc',
    summary: 'cumulative profile',
    frequency: 7,
    color: '#abcabc',
    first_seen: '2026-06-20T00:00:00.000Z',
    last_seen: '2026-06-21T00:00:00.000Z',
  };

  it('lowercases the role and keeps an explicit color', () => {
    const p = rowToPart(base);
    expect(p.roleCategory).toBe('manager');
    expect(p.color).toBe('#abcabc');
    expect(p.frequency).toBe(7);
    expect(p.summary).toBe('cumulative profile');
    expect(p.firstSeen).toEqual(new Date('2026-06-20T00:00:00.000Z'));
  });

  it('keeps color null and defaults other fields when they are missing (GOO-437)', () => {
    // The model must NOT carry a client-derived hex: baking the light palette in
    // at load time froze parts to light-mode colors across theme switches.
    // Render sites fall back through the theme instead.
    const p = rowToPart({ ...base, role_category: '', color: null, description: null, summary: null, frequency: null, first_seen: null, last_seen: null });
    expect(p.roleCategory).toBe('unknown');
    expect(p.color).toBeNull();
    expect(p.frequency).toBe(0);
    expect(p.summary).toBeUndefined();
    expect(p.description).toBeUndefined();
    expect(p.firstSeen).toBeUndefined();
  });

  it('normalizes an empty-string color to null (GOO-437: `||`, not `??`)', () => {
    expect(rowToPart({ ...base, color: '' }).color).toBeNull();
  });
});

describe('rowToMention', () => {
  it('maps a person row', () => {
    const r: PersonRow = {
      id: 'm1', name: 'Mom', canonical_name: 'mom', relationship: 'parent', kind: 'person', valence: -0.6,
      frequency: 3, summary: 's', first_mentioned: '2026-06-20T00:00:00.000Z', last_mentioned: null,
    };
    const m = rowToMention(r);
    expect(m).toMatchObject({ id: 'm1', name: 'Mom', canonicalName: 'mom', type: 'person', relationship: 'parent', valence: -0.6, frequency: 3, summary: 's' });
    expect(m.firstMentioned).toEqual(new Date('2026-06-20T00:00:00.000Z'));
    expect(m.lastMentioned).toBeUndefined();
  });

  it('maps the stored kind through to the mention type (GOO-328; situation since GOO-461)', () => {
    const base = { id: 'm3', name: 'Rex', canonical_name: 'rex', relationship: null, valence: null, frequency: 1, summary: null, first_mentioned: null, last_mentioned: null };
    expect(rowToMention({ ...base, kind: 'pet' }).type).toBe('pet');
    expect(rowToMention({ ...base, kind: 'place' }).type).toBe('place');
    expect(rowToMention({ ...base, kind: 'situation' }).type).toBe('situation');
  });

  it('defaults nullable fields (kind null → person)', () => {
    const m = rowToMention({ id: 'm2', name: 'X', canonical_name: null, relationship: null, kind: null, valence: null, frequency: null, summary: null, first_mentioned: null, last_mentioned: null });
    expect(m.canonicalName).toBeUndefined();
    expect(m.relationship).toBeUndefined();
    expect(m.type).toBe('person');
    expect(m.valence).toBeUndefined();
    expect(m.frequency).toBeUndefined();
    expect(m.summary).toBeUndefined();
  });
});

describe('normalizeMentionKind', () => {
  it('keeps pet, place, and situation (case-insensitive, trimmed)', () => {
    expect(normalizeMentionKind('pet')).toBe('pet');
    expect(normalizeMentionKind('  Place ')).toBe('place');
    expect(normalizeMentionKind('situation')).toBe('situation');
    expect(normalizeMentionKind(' Situation ')).toBe('situation');
  });

  it('maps person, unknown, empty, null, and undefined to person', () => {
    expect(normalizeMentionKind('person')).toBe('person');
    expect(normalizeMentionKind('organization')).toBe('person');
    expect(normalizeMentionKind('')).toBe('person');
    expect(normalizeMentionKind(null)).toBe('person');
    expect(normalizeMentionKind(undefined)).toBe('person');
  });
});

describe('rowToInsight', () => {
  const base: InsightRow = {
    id: 'i1', type: 'pattern', title: 'T', body: 'B', icon: 'star',
    accent_color: '#111', priority: 5, is_read: false, created_at: '2026-06-21T00:00:00.000Z', expires_at: null,
  };

  it('maps an insight', () => {
    const i = rowToInsight(base);
    expect(i).toMatchObject({ id: 'i1', type: 'pattern', title: 'T', body: 'B', icon: 'star', accentColor: '#111', priority: 5, isRead: false });
    expect(i.createdAt).toEqual(new Date('2026-06-21T00:00:00.000Z'));
  });

  it('maps long-form detail and cited parts, dropping nulls and duplicates', () => {
    const i = rowToInsight({
      ...base,
      detail_body: 'A longer reflection.\n\nWith another paragraph.',
      insight_parts: [
        { parts: { id: 'p2', name: 'The Planner', role_category: 'MANAGER' } },
        { parts: null },
        { parts: { id: 'p1', name: 'The Critic', role_category: 'PROTECTOR' } },
        { parts: { id: 'p2', name: 'The Planner', role_category: 'MANAGER' } },
        { parts: { id: 'p3', name: 'Unnamed role', role_category: '' } },
      ],
    });
    expect(i.detailBody).toBe('A longer reflection.\n\nWith another paragraph.');
    expect(i.parts).toEqual([
      { id: 'p1', name: 'The Critic', roleCategory: 'protector' },
      { id: 'p2', name: 'The Planner', roleCategory: 'manager' },
      { id: 'p3', name: 'Unnamed role', roleCategory: 'unknown' },
    ]);
  });

  it('maps the cited entries as evidence, newest first', () => {
    // The order the join returns is unspecified; the user reads these as a little
    // chronology of the claim, so it must not shuffle between renders.
    const i = rowToInsight({
      ...base,
      insight_entries: [
        { entries: { id: 'e-old', title: 'March', summary: 's1', created_at: '2026-03-04T00:00:00.000Z' } },
        { entries: { id: 'e-new', title: 'May', summary: 's2', created_at: '2026-05-19T00:00:00.000Z' } },
      ],
    });
    expect(i.evidence.map((e) => e.id)).toEqual(['e-new', 'e-old']);
    expect(i.evidence[0]).toMatchObject({ id: 'e-new', title: 'May', summary: 's2' });
    expect(i.evidence[0].createdAt).toEqual(new Date('2026-05-19T00:00:00.000Z'));
  });

  it('has empty evidence when the insight cited nothing', () => {
    // The common case: no echoes retrieved, or the model attributed none.
    expect(rowToInsight(base).evidence).toEqual([]);
    expect(rowToInsight({ ...base, insight_entries: null }).evidence).toEqual([]);
    expect(rowToInsight({ ...base, insight_entries: [] }).evidence).toEqual([]);
  });

  it('drops a cited entry the user has since deleted', () => {
    // The FK cascades, but a row can still arrive with a null embed if the delete
    // lands between the query and the read. A receipt must never render as a blank.
    const i = rowToInsight({
      ...base,
      insight_entries: [
        { entries: null },
        { entries: { id: 'e1', title: null, summary: null, created_at: null } },
      ],
    });
    expect(i.evidence).toHaveLength(1);
    expect(i.evidence[0]).toEqual({ id: 'e1', title: undefined, summary: undefined, createdAt: undefined });
  });

  it('sorts an undated cited entry last rather than dropping it', () => {
    // Legacy entries can have no created_at. They are still real evidence, so they
    // sort to the bottom instead of disappearing or destabilising the order.
    const i = rowToInsight({
      ...base,
      insight_entries: [
        { entries: { id: 'undated', title: 'No date', summary: null, created_at: null } },
        { entries: { id: 'dated', title: 'Dated', summary: null, created_at: '2026-04-01T00:00:00.000Z' } },
      ],
    });
    expect(i.evidence.map((e) => e.id)).toEqual(['dated', 'undated']);

    // Same result from the opposite input order — the join's row order must not leak
    // into what the user sees.
    const reversed = rowToInsight({
      ...base,
      insight_entries: [
        { entries: { id: 'dated', title: 'Dated', summary: null, created_at: '2026-04-01T00:00:00.000Z' } },
        { entries: { id: 'undated', title: 'No date', summary: null, created_at: null } },
      ],
    });
    expect(reversed.evidence.map((e) => e.id)).toEqual(['dated', 'undated']);
  });

  it('sorts a pre-1970 cited entry above an undated one', () => {
    // The reason "undated sorts last" is a rule rather than a 0 substitution: a
    // negative epoch would rank BELOW the substituted 0 and push a real, dated entry
    // underneath one that has no date at all.
    const i = rowToInsight({
      ...base,
      insight_entries: [
        { entries: { id: 'undated', title: 'No date', summary: null, created_at: null } },
        { entries: { id: 'ancient', title: 'Old', summary: null, created_at: '1969-07-20T00:00:00.000Z' } },
      ],
    });
    expect(i.evidence.map((e) => e.id)).toEqual(['ancient', 'undated']);
  });

  it('keeps two undated cited entries in a stable order', () => {
    const i = rowToInsight({
      ...base,
      insight_entries: [
        { entries: { id: 'first', title: 'A', summary: null, created_at: null } },
        { entries: { id: 'second', title: 'B', summary: null, created_at: null } },
      ],
    });
    expect(i.evidence.map((e) => e.id)).toEqual(['first', 'second']);
  });

  it('dedupes a cited entry that appears twice', () => {
    const i = rowToInsight({
      ...base,
      insight_entries: [
        { entries: { id: 'dup', title: 'A', summary: null, created_at: '2026-04-01T00:00:00.000Z' } },
        { entries: { id: 'dup', title: 'A', summary: null, created_at: '2026-04-01T00:00:00.000Z' } },
      ],
    });
    expect(i.evidence).toHaveLength(1);
  });

  it('defaults nullable fields', () => {
    const i = rowToInsight({ ...base, detail_body: null, insight_parts: null, icon: null, accent_color: null, priority: null, created_at: null });
    expect(i.priority).toBe(0);
    expect(i.detailBody).toBeUndefined();
    expect(i.parts).toEqual([]);
    expect(i.accentColor).toBeUndefined();
    expect(i.icon).toBeUndefined();
    expect(i.createdAt).toBeUndefined();
  });
});

describe('isInsightActive', () => {
  const r = (expires: string | null): InsightRow => ({
    id: 'i', type: 't', title: 'T', body: 'B', icon: null, accent_color: null,
    priority: 0, is_read: false, created_at: null, expires_at: expires,
  });
  const now = new Date('2026-06-21T00:00:00.000Z');

  it('is active when there is no expiry', () => {
    expect(isInsightActive(r(null), now)).toBe(true);
  });
  it('defaults now to the current time when omitted', () => {
    expect(isInsightActive(r(null))).toBe(true);
  });
  it('is active when expiry is in the future', () => {
    expect(isInsightActive(r('2026-06-22T00:00:00.000Z'), now)).toBe(true);
  });
  it('is inactive when expired', () => {
    expect(isInsightActive(r('2026-06-20T00:00:00.000Z'), now)).toBe(false);
  });
});
