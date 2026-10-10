import { locallyReadInsightIds } from '../journalStoreHelpers';
import {
  mapFirestoreEntries,
  mapFirestoreEntryParts,
  mapFirestoreEntryPersons,
  mapFirestoreInsights,
  mapFirestoreMentions,
  mapFirestoreMention,
  mapFirestoreParts,
  mapFirestorePart,
  mapSupabaseMention,
  mapSupabasePart,
  toFSEntry,
  toFSInsight,
} from '../journalStoreMappers';

type FirestoreDoc = { id: string; data: () => Record<string, unknown> };

/** Stands in for a Firestore QuerySnapshot: the mappers only ever call forEach. */
function snapshotOf(rows: FirestoreDoc[]): { forEach: (fn: (d: FirestoreDoc) => void) => void } {
  return { forEach: (fn) => rows.forEach(fn) };
}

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

  it('maps a firestore part detail with the same fields as the detail loader', () => {
    const firstSeen = new Date('2026-01-02T03:04:05.000Z');
    const lastSeen = { seconds: 1_767_319_445 };
    expect(mapFirestorePart({
      id: 'p1',
      data: () => ({
        name: 'Protector',
        canonicalName: 'protector',
        roleCategory: 'Manager',
        description: 'Keeps watch',
        frequency: 3,
        firstSeen,
        lastSeen,
        color: '#abcdef',
      }),
    })).toEqual({
      id: 'p1',
      name: 'Protector',
      canonicalName: 'protector',
      roleCategory: 'manager',
      description: 'Keeps watch',
      frequency: 3,
      firstSeen,
      lastSeen: new Date(lastSeen.seconds * 1000),
      color: '#abcdef',
    });
  });

  it('defaults missing and malformed firestore part detail fields', () => {
    expect(mapFirestorePart({
      id: 'p2',
      data: () => ({ name: '', canonicalName: null, roleCategory: '', description: null, frequency: 'often', color: null }),
    })).toEqual({
      id: 'p2',
      name: '',
      canonicalName: '',
      roleCategory: 'unknown',
      description: undefined,
      frequency: undefined,
      firstSeen: undefined,
      lastSeen: undefined,
      color: undefined,
    });
  });

  it('maps a firestore mention detail and tolerates missing or malformed fields', () => {
    const firstMentioned = new Date('2026-02-03T04:05:06.000Z');
    expect(mapFirestoreMention({
      id: 'm1',
      data: () => ({
        name: 'Mina',
        canonicalName: 'mina',
        type: 'person',
        relationship: '  sister  ',
        valence: -1,
        frequency: 4,
        firstMentioned,
        lastMentioned: { seconds: 1_767_319_445 },
        summary: 'A complicated relationship.',
      }),
    })).toEqual({
      id: 'm1',
      name: 'Mina',
      canonicalName: 'mina',
      type: 'person',
      relationship: 'sister',
      valence: -1,
      frequency: 4,
      firstMentioned,
      lastMentioned: new Date(1_767_319_445 * 1000),
      summary: 'A complicated relationship.',
    });
    expect(mapFirestoreMention({
      id: 'm2',
      data: () => ({ name: '', type: 4, relationship: '  ', valence: 'warm', frequency: null, summary: null }),
    })).toEqual({
      id: 'm2',
      name: '',
      canonicalName: '',
      type: 'person',
      relationship: undefined,
      valence: undefined,
      frequency: undefined,
      firstMentioned: undefined,
      lastMentioned: undefined,
      summary: undefined,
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

  it('maps firestore entry documents', () => {
    const rows: Array<{ id: string; data: () => Record<string, unknown> }> = [{
      id: 'e1',
      data: () => ({
        transcript: 'hello',
        status: 'received',
        parts: [{ name: 'Part', roleCategory: 'Manager' }],
      }),
    }];
    expect(mapFirestoreEntries({ forEach: (fn) => rows.forEach(fn) })).toEqual([{
      id: 'e1',
      transcript: 'hello',
      status: 'received',
      title: undefined,
      partsCount: undefined,
      parts: [{ name: 'Part', roleCategory: 'manager' }],
      analysis: undefined,
      createdAt: undefined,
      updatedAt: undefined,
      analysisError: undefined,
    }]);
  });

  it('maps firestore entry part rows and defaults absent or malformed values', () => {
    expect(mapFirestoreEntryParts(snapshotOf([
      {
        id: 'detail-1',
        data: () => ({
          partId: 'p1',
          name: 'Protector',
          roleCategory: 'Manager',
          quote: 'I can handle this.',
          sentiment: 0,
        }),
      },
      {
        id: 'detail-2',
        data: () => ({ partId: '', name: '', roleCategory: '', quote: undefined, sentiment: 'warm' }),
      },
      {
        id: 'detail-3',
        data: () => ({ partId: 42, name: { text: 'Protector' }, roleCategory: {}, quote: {}, sentiment: false }),
      },
    ]))).toEqual([
      {
        partId: 'p1',
        name: 'Protector',
        roleCategory: 'manager',
        quote: 'I can handle this.',
        sentiment: 0,
      },
      { partId: 'detail-2', name: '', roleCategory: 'unknown', quote: null, sentiment: null },
      { partId: 'detail-3', name: '', roleCategory: 'unknown', quote: null, sentiment: null },
    ]);
  });

  it('maps firestore entry person rows with legacy ids and defaults', () => {
    expect(mapFirestoreEntryPersons(snapshotOf([
      { id: 'detail-1', data: () => ({ personId: 'm1', name: 'Mina', context: 'my friend' }) },
      { id: 'detail-2', data: () => ({ personId: null, person_id: 'm2', name: '', context: undefined }) },
      { id: 'detail-3', data: () => ({ personId: null, person_id: null }) },
      { id: 'detail-4', data: () => ({ personId: 7, person_id: {}, name: 9, context: [] }) },
    ]))).toEqual([
      { personId: 'm1', name: 'Mina', context: 'my friend' },
      { personId: 'm2', name: '', context: null },
      { personId: 'detail-3', name: '', context: null },
      { personId: 'detail-4', name: '', context: null },
    ]);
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

  it('falls back to defaults for a sparse or malformed firestore entry document', () => {
    const [mapped] = mapFirestoreEntries(snapshotOf([{
      id: 'e2',
      // A non-string title and a non-string analysisError stand in for an old
      // or malformed write; neither may reach the renderer as text.
      data: () => ({ title: 42, analysisError: { message: 'nope' }, createdAt: new Date(0) }),
    }]));

    expect(mapped).toEqual({
      id: 'e2',
      transcript: '',
      status: 'unknown',
      title: undefined,
      partsCount: undefined,
      parts: undefined,
      analysis: undefined,
      createdAt: new Date(0),
      updatedAt: undefined,
      analysisError: undefined,
    });
  });

  it('keeps a string title and analysisError on a firestore entry document', () => {
    const [mapped] = mapFirestoreEntries(snapshotOf([{
      id: 'e3',
      data: () => ({
        transcript: 't', status: 'failed', title: 'A title', analysisError: 'stage failed',
      }),
    }]));

    expect(mapped).toMatchObject({ title: 'A title', analysisError: 'stage failed' });
  });

  it('maps firestore part documents with their supplied fields', () => {
    expect(mapFirestoreParts(snapshotOf([{
      id: 'p1',
      data: () => ({
        name: 'Protector',
        canonicalName: 'protector',
        roleCategory: 'manager',
        description: 'desc',
        frequency: 3,
        firstSeen: { seconds: 1 },
        lastSeen: { seconds: 2 },
        color: '#123456',
      }),
    }]))).toEqual([{
      id: 'p1',
      name: 'Protector',
      canonicalName: 'protector',
      roleCategory: 'manager',
      description: 'desc',
      frequency: 3,
      firstSeen: new Date(1000),
      lastSeen: new Date(2000),
      color: '#123456',
    }]);
  });

  it('falls back to the part name when a firestore part has no canonical name', () => {
    const [mapped] = mapFirestoreParts(snapshotOf([{
      id: 'p2',
      // A non-string colour must not reach the renderer as one (GOO-437).
      data: () => ({ name: 'Protector', color: 0x123456 }),
    }]));

    expect(mapped).toMatchObject({
      name: 'Protector',
      canonicalName: 'Protector',
      roleCategory: 'unknown',
      color: undefined,
    });
  });

  it('empties the name and canonical name of a firestore part document with neither', () => {
    const [mapped] = mapFirestoreParts(snapshotOf([{ id: 'p3', data: () => ({}) }]));

    expect(mapped).toEqual({
      id: 'p3',
      name: '',
      canonicalName: '',
      roleCategory: 'unknown',
      description: undefined,
      frequency: undefined,
      firstSeen: undefined,
      lastSeen: undefined,
      color: undefined,
    });
  });

  it('maps firestore mention documents with their supplied fields', () => {
    expect(mapFirestoreMentions(snapshotOf([{
      id: 'm1',
      data: () => ({
        name: 'Alex B',
        canonicalName: 'alex',
        type: 'place',
        relationship: '  sister  ',
        valence: -0.25,
        frequency: 7,
        associatedPartIds: ['p1'],
        firstMentioned: { seconds: 1 },
        lastMentioned: { seconds: 2 },
        summary: 'a sister',
      }),
    }]))).toEqual([{
      id: 'm1',
      name: 'Alex B',
      canonicalName: 'alex',
      type: 'place',
      relationship: 'sister',
      valence: -0.25,
      frequency: 7,
      associatedPartIds: ['p1'],
      firstMentioned: new Date(1000),
      lastMentioned: new Date(2000),
      summary: 'a sister',
    }]);
  });

  it('drops a whitespace-only relationship on a firestore mention document', () => {
    const [mapped] = mapFirestoreMentions(snapshotOf([{
      id: 'm2',
      data: () => ({ name: 'Alex', relationship: '   ' }),
    }]));

    expect(mapped).toMatchObject({ canonicalName: 'Alex', relationship: undefined });
  });

  it('coerces malformed firestore mention fields to safe defaults', () => {
    const [mapped] = mapFirestoreMentions(snapshotOf([{
      id: 'm3',
      // A non-string type would throw when mentionSubtypeLabel trims it.
      data: () => ({ type: 7, relationship: 12, valence: 'high' }),
    }]));

    expect(mapped).toEqual({
      id: 'm3',
      name: '',
      canonicalName: '',
      type: 'person',
      relationship: undefined,
      valence: undefined,
      frequency: undefined,
      associatedPartIds: undefined,
      firstMentioned: undefined,
      lastMentioned: undefined,
      summary: undefined,
    });
  });

  it('maps firestore insight documents with their supplied fields', () => {
    expect(mapFirestoreInsights(snapshotOf([{
      id: 'i1',
      data: () => ({
        type: 'pattern',
        title: 'Title',
        body: 'Body',
        icon: 'star',
        accentColor: '#abcdef',
        detailBody: 'Detail',
        priority: 2,
        isRead: true,
        createdAt: { seconds: 1 },
      }),
    }]))).toEqual([{
      id: 'i1',
      type: 'pattern',
      title: 'Title',
      body: 'Body',
      icon: 'star',
      accentColor: '#abcdef',
      detailBody: 'Detail',
      priority: 2,
      isRead: true,
      createdAt: new Date(1000),
      // The legacy Firestore path has no insight_entries equivalent.
      evidence: [],
      parts: [],
    }]);
  });

  it('drops an empty accentColor string on a firestore insight document', () => {
    const [mapped] = mapFirestoreInsights(snapshotOf([{
      id: 'i2',
      data: () => ({ accentColor: '' }),
    }]));

    expect(mapped.accentColor).toBeUndefined();
  });

  it('falls back to defaults for a sparse or malformed firestore insight document', () => {
    const [mapped] = mapFirestoreInsights(snapshotOf([{
      id: 'i3',
      // A truthy non-string accentColor must not reach the renderer as a colour.
      data: () => ({ accentColor: 0xabcdef, detailBody: 9 }),
    }]));

    expect(mapped).toEqual({
      id: 'i3',
      type: '',
      title: '',
      body: '',
      icon: '',
      accentColor: undefined,
      detailBody: undefined,
      priority: 0,
      isRead: false,
      createdAt: undefined,
      evidence: [],
      parts: [],
    });
  });
});

describe('mapFirestoreInsights local read state and untyped fields', () => {
  afterEach(() => locallyReadInsightIds.clear());

  it('keeps an insight read that this session marked read, as toFSInsight does', () => {
    // A refresh fetched before the read landed would otherwise revert the badge.
    locallyReadInsightIds.add('i1');
    const [mapped] = mapFirestoreInsights(snapshotOf([
      { id: 'i1', data: () => ({ isRead: false }) },
    ]));
    expect(mapped.isRead).toBe(true);
  });

  it('does not invent a read state for an insight nobody read', () => {
    const [mapped] = mapFirestoreInsights(snapshotOf([
      { id: 'i2', data: () => ({}) },
    ]));
    expect(mapped.isRead).toBe(false);
  });

  it('drops truthy non-string and non-number fields instead of asserting them through', () => {
    // `as` does not coerce: an old or malformed write would otherwise reach the renderer.
    const [mapped] = mapFirestoreInsights(snapshotOf([
      { id: 'i3', data: () => ({ type: {}, title: 7, body: [], icon: {}, priority: '1', isRead: 'yes' }) },
    ]));
    expect(mapped).toMatchObject({ type: '', title: '', body: '', icon: '', priority: 0, isRead: false });
  });
});
