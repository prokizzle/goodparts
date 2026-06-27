import {
  rowToEntry,
  rowToPart,
  rowToMention,
  rowToInsight,
  isInsightActive,
  type EntryRow,
  type PartRow,
  type PersonRow,
  type InsightRow,
} from '../mappers';
import { roleCategoryToColor } from '../../design-tokens/colors';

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

describe('rowToEntry', () => {
  it('prefers cleaned transcript and maps analysis + dates', () => {
    const e = rowToEntry(baseEntry);
    expect(e.transcript).toBe('cleaned');
    expect(e.status).toBe('enriched');
    expect(e.title).toBe('A Tense Call');
    expect(e.analysis).toEqual({ mood: { primary: 'anxious' }, themes: ['work'], summary: 'a summary' });
    expect(e.createdAt).toEqual(new Date('2026-06-21T00:00:00.000Z'));
    expect(e.updatedAt).toEqual(new Date('2026-06-21T01:00:00.000Z'));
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

  it('reads partsCount from the embedded entry_parts count, defaulting to 0', () => {
    expect(rowToEntry({ ...baseEntry, entry_parts: [{ count: 4 }] }).partsCount).toBe(4);
    expect(rowToEntry(baseEntry).partsCount).toBe(0);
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

  it('derives color and defaults when fields are missing', () => {
    const p = rowToPart({ ...base, role_category: '', color: null, description: null, summary: null, frequency: null, first_seen: null, last_seen: null });
    expect(p.roleCategory).toBe('unknown');
    expect(p.color).toBe(roleCategoryToColor('unknown'));
    expect(p.frequency).toBe(0);
    expect(p.summary).toBeUndefined();
    expect(p.description).toBeUndefined();
    expect(p.firstSeen).toBeUndefined();
  });
});

describe('rowToMention', () => {
  it('maps a person row', () => {
    const r: PersonRow = {
      id: 'm1', name: 'Mom', canonical_name: 'mom', relationship: 'parent',
      frequency: 3, summary: 's', first_mentioned: '2026-06-20T00:00:00.000Z', last_mentioned: null,
    };
    const m = rowToMention(r);
    expect(m).toMatchObject({ id: 'm1', name: 'Mom', canonicalName: 'mom', type: 'person', frequency: 3, summary: 's' });
    expect(m.firstMentioned).toEqual(new Date('2026-06-20T00:00:00.000Z'));
    expect(m.lastMentioned).toBeUndefined();
  });

  it('defaults nullable fields', () => {
    const m = rowToMention({ id: 'm2', name: 'X', canonical_name: null, relationship: null, frequency: null, summary: null, first_mentioned: null, last_mentioned: null });
    expect(m.canonicalName).toBeUndefined();
    expect(m.frequency).toBeUndefined();
    expect(m.summary).toBeUndefined();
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

  it('defaults nullable fields', () => {
    const i = rowToInsight({ ...base, icon: null, accent_color: null, priority: null, created_at: null });
    expect(i.priority).toBe(0);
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
