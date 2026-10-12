import { locallyReadInsightIds } from '../journalStoreHelpers';
import {
  mapSupabaseMention,
  mapSupabasePart,
  toFSEntry,
  toFSInsight,
} from '../journalStoreMappers';

describe('journalStoreMappers', () => {
  beforeEach(() => {
    locallyReadInsightIds.clear();
  });

  it('maps supabase parts and mentions', () => {
    expect(mapSupabasePart({
      id: 'p1',
      name: 'Protector',
      canonicalName: 'protector',
      roleCategory: 'manager',
      color: null,
    })).toEqual({
      id: 'p1',
      name: 'Protector',
      canonicalName: 'protector',
      roleCategory: 'manager',
      color: undefined,
    });

    expect(mapSupabaseMention({
      id: 'm1',
      name: 'Alex',
      type: 'person',
    })).toMatchObject({
      id: 'm1',
      name: 'Alex',
      canonicalName: 'Alex',
      type: 'person',
    });
  });

  it('merges locally read insight ids into toFSInsight', () => {
    locallyReadInsightIds.add('i1');
    expect(toFSInsight({
      id: 'i1',
      type: 'pattern',
      title: 'Title',
      body: 'Body',
      icon: 'star',
      priority: 1,
      isRead: false,
      evidence: [],
      parts: [],
    }).isRead).toBe(true);
  });

  it('carries every journal entry field through toFSEntry', () => {
    const createdAt = new Date('2026-01-02T03:04:05.000Z');
    const updatedAt = new Date('2026-01-03T03:04:05.000Z');

    expect(toFSEntry({
      id: 'e1',
      transcript: 'hello',
      status: 'enriched',
      title: 'A title',
      partsCount: 2,
      parts: [{ name: 'Part', roleCategory: 'manager' }],
      analysis: { summary: 'summary' },
      createdAt,
      createdAtIso: '2026-01-02T03:04:05.123456+00:00',
      updatedAt,
      analysisError: 'boom',
    })).toEqual({
      id: 'e1',
      transcript: 'hello',
      status: 'enriched',
      title: 'A title',
      partsCount: 2,
      parts: [{ name: 'Part', roleCategory: 'manager' }],
      analysis: { summary: 'summary' },
      createdAt,
      createdAtIso: '2026-01-02T03:04:05.123456+00:00',
      updatedAt,
      analysisError: 'boom',
    });
  });

  // GOO-787: the feed card and entry detail read the letter off the store's FSEntry.
  it('carries an unsent letter into the store entry, and adds none to a plain one', () => {
    const letter = { kind: 'to_part' as const, name: 'The Critic', partId: 'p1' };
    expect(toFSEntry({ id: 'e1', transcript: 'hi', status: 'enriched', partsCount: 0, letter }).letter).toEqual(letter);
    expect('letter' in toFSEntry({ id: 'e2', transcript: 'hi', status: 'enriched', partsCount: 0 })).toBe(false);
  });

  // GOO-1007: the Insights tab's progress state reads both off the store's entries.
  it('carries the source and the occurred date into the store entry, and only when set', () => {
    const occurredAt = new Date('2026-08-01T09:00:00.000Z');
    const entry = toFSEntry({ id: 'e1', transcript: 'hi', status: 'enriched', partsCount: 0, source: 'take', occurredAt });
    expect(entry.source).toBe('take');
    expect(entry.occurredAt).toBe(occurredAt);
    const bare = toFSEntry({ id: 'e2', transcript: 'hi', status: 'enriched', partsCount: 0 });
    expect('source' in bare).toBe(false);
    expect('occurredAt' in bare).toBe(false);
  });

  // GOO-1040: the entry screen reads a kept delete's stamp off the store's entry.
  it('carries the submit keys into the store entry, and only when set', () => {
    const entry = toFSEntry({ id: 'e1', transcript: 'hi', status: 'failed', partsCount: 0, clientSubmitKey: 'k', audioObjectKey: 'u1/k.wav' });
    expect(entry).toMatchObject({ clientSubmitKey: 'k', audioObjectKey: 'u1/k.wav' });
    const bare = toFSEntry({ id: 'e2', transcript: 'hi', status: 'enriched', partsCount: 0 });
    expect('clientSubmitKey' in bare).toBe(false);
    expect('audioObjectKey' in bare).toBe(false);
  });

  it('carries the delete stamp into the store entry, and only when set', () => {
    const deletingAt = new Date('2026-10-09T08:00:00.000Z');
    expect(toFSEntry({ id: 'e1', transcript: 'hi', status: 'received', partsCount: 0, deletingAt }).deletingAt).toBe(deletingAt);
    expect('deletingAt' in toFSEntry({ id: 'e2', transcript: 'hi', status: 'enriched', partsCount: 0 })).toBe(false);
  });

  // GOO-910: home reads the subject off the store's entries to retire a card answered today.
  it('carries the subject an entry is about into the store entry, and only when set', () => {
    const subject = { kind: 'mention' as const, id: 'm1' };
    expect(toFSEntry({ id: 'e1', transcript: 'hi', status: 'enriched', partsCount: 0, subject }).subject).toEqual(subject);
    expect('subject' in toFSEntry({ id: 'e2', transcript: 'hi', status: 'enriched', partsCount: 0 })).toBe(false);
  });

  // GOO-763: the entry screen reads the reflection off the store's FSEntry, so the store
  // mapping must carry it, not just the loader's JournalEntry.
  it('carries the reflection from the loaded entry into the store entry', () => {
    const mapped = toFSEntry({
      id: 'e1',
      transcript: 'hello',
      status: 'enriched',
      partsCount: 0,
      analysis: {
        mood: { primary: 'calm' },
        themes: ['rest'],
        summary: 'A recap.',
        reflection: 'A part of you kept watch.',
      },
    });
    expect(mapped.analysis).toEqual({
      mood: { primary: 'calm' },
      themes: ['rest'],
      summary: 'A recap.',
      reflection: 'A part of you kept watch.',
    });
  });

  it('leaves an entry with no analysis without one', () => {
    expect(toFSEntry({ id: 'e2', transcript: '', status: 'received', partsCount: 0 }).analysis).toBeUndefined();
  });

  it('keeps a supplied icon and leaves an already-read insight read', () => {
    expect(toFSInsight({
      id: 'i2',
      type: 'pattern',
      title: 'Title',
      body: 'Body',
      detailBody: 'Detail',
      icon: 'star',
      accentColor: '#abcdef',
      priority: 3,
      isRead: true,
      createdAt: new Date('2026-02-01T00:00:00.000Z'),
      evidence: [],
      parts: [],
    })).toMatchObject({ icon: 'star', accentColor: '#abcdef', isRead: true });
  });

  it('defaults a missing insight icon to empty and leaves accentColor absent', () => {
    const mapped = toFSInsight({
      id: 'i3',
      type: 'pattern',
      title: 'Title',
      body: 'Body',
      priority: 0,
      isRead: false,
      evidence: [],
      parts: [],
    });

    expect(mapped.icon).toBe('');
    // GOO-438: absent, not a hex — the render site falls back to the themed accent.
    expect(mapped.accentColor).toBeUndefined();
    expect(mapped.isRead).toBe(false);
  });

  it('keeps a supabase part colour and canonical mention name when supplied', () => {
    expect(mapSupabasePart({
      id: 'p2',
      name: 'Critic',
      canonicalName: 'critic',
      roleCategory: 'manager',
      description: 'desc',
      summary: 'sum',
      frequency: 4,
      firstSeen: new Date('2026-01-01T00:00:00.000Z'),
      lastSeen: new Date('2026-01-05T00:00:00.000Z'),
      color: '#123456',
    }).color).toBe('#123456');

    expect(mapSupabaseMention({
      id: 'm2',
      name: 'Alex B',
      canonicalName: 'alex',
      type: 'person',
      relationship: 'friend',
      valence: 0.5,
      frequency: 2,
      firstMentioned: new Date('2026-01-01T00:00:00.000Z'),
      lastMentioned: new Date('2026-01-05T00:00:00.000Z'),
      summary: 'a friend',
    }).canonicalName).toBe('alex');
  });
});
