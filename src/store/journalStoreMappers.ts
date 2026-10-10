import type { Insight, JournalEntry } from '../data/model';
import { dateFromTimestamp } from './dateHelpers';
import type { FSEntry, FSInsight, FSMention, FSPart } from './journalStoreTypes';
import { locallyReadInsightIds } from './journalStoreHelpers';

type FirestoreDocument = { id: string; data: () => Record<string, unknown> };

/** Maps a single Firestore part document for the part detail screen. */
export function mapFirestorePart(doc: FirestoreDocument): FSPart {
  const data = doc.data();
  return {
    id: doc.id,
    name: (data.name as string) || '',
    canonicalName: (data.canonicalName as string) || (data.name as string) || '',
    roleCategory: ((data.roleCategory as string) || 'unknown').toLowerCase(),
    description: (data.description as string | null | undefined) ?? undefined,
    frequency: typeof data.frequency === 'number' ? data.frequency : undefined,
    firstSeen: dateFromTimestamp(data.firstSeen),
    lastSeen: dateFromTimestamp(data.lastSeen),
    color: (data.color as string | null | undefined) ?? undefined,
  };
}

/** Maps a single Firestore mention document for the mention detail screen. */
export function mapFirestoreMention(doc: FirestoreDocument): FSMention {
  const data = doc.data();
  return {
    id: doc.id,
    name: (data.name as string) || '',
    canonicalName: (data.canonicalName as string) || (data.name as string) || '',
    type: (typeof data.type === 'string' ? data.type : 'person') as FSMention['type'],
    relationship: typeof data.relationship === 'string' ? data.relationship.trim() || undefined : undefined,
    valence: typeof data.valence === 'number' ? data.valence : undefined,
    frequency: typeof data.frequency === 'number' ? data.frequency : undefined,
    firstMentioned: dateFromTimestamp(data.firstMentioned) ?? undefined,
    lastMentioned: dateFromTimestamp(data.lastMentioned) ?? undefined,
    summary: (data.summary as string | null | undefined) ?? undefined,
  };
}

/** JournalEntry (from the loaders) → the store's FSEntry shape. Shared by the
 *  initial load and loadMoreEntries so the mapping stays in one place. */
export function toFSEntry(x: JournalEntry): FSEntry {
  return {
    id: x.id, transcript: x.transcript, status: x.status, title: x.title,
    partsCount: x.partsCount, parts: x.parts,
    // Spelled out, not passed through: a new field the model gains must be carried here on
    // purpose, as reflection (GOO-763) is, rather than surviving only as an untyped extra.
    analysis: x.analysis && {
      mood: x.analysis.mood, themes: x.analysis.themes, summary: x.analysis.summary,
      reflection: x.analysis.reflection,
    },
    createdAt: x.createdAt, createdAtIso: x.createdAtIso,
    updatedAt: x.updatedAt, analysisError: x.analysisError,
    ...(x.letter ? { letter: x.letter } : {}),
    ...(x.subject ? { subject: x.subject } : {}),
    ...(x.source ? { source: x.source } : {}),
    ...(x.occurredAt ? { occurredAt: x.occurredAt } : {}),
    ...(x.deletingAt ? { deletingAt: x.deletingAt } : {}),
    ...(x.clientSubmitKey ? { clientSubmitKey: x.clientSubmitKey } : {}),
    ...(x.audioObjectKey ? { audioObjectKey: x.audioObjectKey } : {}),
  };
}

export function toFSInsight(x: Insight): FSInsight {
  return {
    id: x.id,
    type: x.type,
    title: x.title,
    body: x.body,
    detailBody: x.detailBody,
    icon: x.icon ?? '',
    // GOO-438: pass through as-is — absent stays absent so render sites can
    // fall back to the themed accent/accentText pair.
    accentColor: x.accentColor,
    priority: x.priority,
    isRead: x.isRead || locallyReadInsightIds.has(x.id),
    createdAt: x.createdAt,
    evidence: x.evidence,
    parts: x.parts,
  };
}

/** Maps a Supabase part row to the store's FSPart shape. */
export function mapSupabasePart(x: {
  id: string;
  name: string;
  canonicalName: string;
  roleCategory: string;
  description?: string;
  summary?: string;
  frequency?: number;
  firstSeen?: Date;
  lastSeen?: Date;
  color?: string | null;
}): FSPart {
  return {
    id: x.id, name: x.name, canonicalName: x.canonicalName, roleCategory: x.roleCategory,
    description: x.description, summary: x.summary, frequency: x.frequency,
    // Part.color is string | null (GOO-437); FSPart keeps `color?: string`.
    firstSeen: x.firstSeen, lastSeen: x.lastSeen, color: x.color ?? undefined,
  };
}

/** Maps a Supabase mention row to the store's FSMention shape. */
export function mapSupabaseMention(x: {
  id: string;
  name: string;
  canonicalName?: string;
  type: FSMention['type'];
  relationship?: string;
  valence?: number;
  frequency?: number;
  firstMentioned?: Date;
  lastMentioned?: Date;
  summary?: string;
}): FSMention {
  return {
    id: x.id, name: x.name, canonicalName: x.canonicalName || x.name,
    type: x.type, relationship: x.relationship, valence: x.valence, frequency: x.frequency,
    firstMentioned: x.firstMentioned, lastMentioned: x.lastMentioned, summary: x.summary,
  };
}

/** Maps Firestore entry documents to FSEntry rows for loadAll. */
export function mapFirestoreEntries(
  entrySnap: { forEach: (fn: (d: { id: string; data: () => Record<string, unknown> }) => void) => void },
): FSEntry[] {
  const entries: FSEntry[] = [];
  entrySnap.forEach((d) => {
    const data = d.data();
    entries.push({
      id: d.id, transcript: (data.transcript as string) || '',
      status: (data.status as string) || 'unknown',
      title: typeof data.title === 'string' ? data.title : undefined,
      partsCount: data.partsCount as number | undefined,
      parts: data.parts
        ? (data.parts as Array<{ name: string; roleCategory: string }>).map((p) => ({
          ...p,
          roleCategory: p.roleCategory.toLowerCase(),
        }))
        : undefined,
      analysis: data.analysis as FSEntry['analysis'],
      createdAt: dateFromTimestamp(data.createdAt),
      updatedAt: dateFromTimestamp(data.updatedAt),
      analysisError: typeof data.analysisError === 'string' ? data.analysisError : undefined,
    });
  });
  return entries;
}

/** Maps Firestore entry part rows for a detail screen. */
export function mapFirestoreEntryParts(
  entryPartsSnap: {
    forEach: (fn: (d: { id: string; data: () => Record<string, unknown> }) => void) => void;
  },
): Array<{
  partId: string;
  name: string;
  roleCategory: string;
  quote: string | null;
  sentiment: number | null;
}> {
  const entryParts: Array<{
    partId: string;
    name: string;
    roleCategory: string;
    quote: string | null;
    sentiment: number | null;
  }> = [];
  entryPartsSnap.forEach((d) => {
    const data = d.data();
    entryParts.push({
      partId: typeof data.partId === 'string' && data.partId ? data.partId : d.id,
      name: typeof data.name === 'string' ? data.name : '',
      roleCategory:
        typeof data.roleCategory === 'string' && data.roleCategory
          ? data.roleCategory.toLowerCase()
          : 'unknown',
      quote: typeof data.quote === 'string' ? data.quote : null,
      sentiment: typeof data.sentiment === 'number' ? data.sentiment : null,
    });
  });
  return entryParts;
}

/** Maps Firestore entry person rows for a detail screen. */
export function mapFirestoreEntryPersons(
  entryPersonsSnap: {
    forEach: (fn: (d: { id: string; data: () => Record<string, unknown> }) => void) => void;
  },
): Array<{ personId: string | null; name: string; context: string | null }> {
  const entryPersons: Array<{ personId: string | null; name: string; context: string | null }> = [];
  entryPersonsSnap.forEach((d) => {
    const data = d.data();
    entryPersons.push({
      personId:
        typeof data.personId === 'string'
          ? data.personId
          : typeof data.person_id === 'string'
            ? data.person_id
            : d.id,
      name: typeof data.name === 'string' ? data.name : '',
      context: typeof data.context === 'string' ? data.context : null,
    });
  });
  return entryPersons;
}

/** Maps Firestore part documents to FSPart rows for loadAll. */
export function mapFirestoreParts(
  partSnap: { forEach: (fn: (d: { id: string; data: () => Record<string, unknown> }) => void) => void },
): FSPart[] {
  const parts: FSPart[] = [];
  partSnap.forEach((d) => {
    const data = d.data();
    parts.push({
      id: d.id, name: (data.name as string) || '', canonicalName: (data.canonicalName as string) || (data.name as string) || '',
      roleCategory: (data.roleCategory as string) || 'unknown', description: data.description as string | undefined,
      frequency: data.frequency as number | undefined, firstSeen: dateFromTimestamp(data.firstSeen),
      lastSeen: dateFromTimestamp(data.lastSeen),
      // GOO-437: doc-supplied color or nothing — the old roleCategoryToColor
      // fallback froze the light hex into the model, defeating dark mode.
      // Render sites fall back through the theme instead (same as loadPart).
      color: typeof data.color === 'string' ? data.color : undefined,
    });
  });
  return parts;
}

/** Maps Firestore mention documents to FSMention rows for loadAll. */
export function mapFirestoreMentions(
  mentionSnap: { forEach: (fn: (d: { id: string; data: () => Record<string, unknown> }) => void) => void },
): FSMention[] {
  const mentions: FSMention[] = [];
  mentionSnap.forEach((d) => {
    const data = d.data();
    mentions.push({
      id: d.id, name: (data.name as string) || '', canonicalName: (data.canonicalName as string) || (data.name as string) || '',
      // Coerce the untyped Firestore fields to strings — a malformed/old doc could
      // hold a non-string, which would throw when mentionSubtypeLabel trims it.
      type: (typeof data.type === 'string' ? data.type : 'person') as FSMention['type'],
      relationship: typeof data.relationship === 'string' ? data.relationship.trim() || undefined : undefined,
      valence: typeof data.valence === 'number' ? data.valence : undefined,
      frequency: data.frequency as number | undefined,
      associatedPartIds: data.associatedPartIds as string[] | undefined,
      firstMentioned: dateFromTimestamp(data.firstMentioned),
      lastMentioned: dateFromTimestamp(data.lastMentioned),
      summary: data.summary as string | undefined,
    });
  });
  return mentions;
}

/** Maps Firestore insight documents to FSInsight rows for loadAll. */
export function mapFirestoreInsights(
  insightSnap: { forEach: (fn: (d: { id: string; data: () => Record<string, unknown> }) => void) => void },
): FSInsight[] {
  const insights: FSInsight[] = [];
  insightSnap.forEach((d) => {
    const data = d.data();
    insights.push({
      // typeof-guarded, not asserted: `as` does not coerce, so a truthy non-string from an
      // old or malformed write would flow straight into render paths that assume a string.
      // The sibling mappers already guard their untyped Firestore fields this way.
      id: d.id,
      type: typeof data.type === 'string' ? data.type : '',
      title: typeof data.title === 'string' ? data.title : '',
      body: typeof data.body === 'string' ? data.body : '',
      icon: typeof data.icon === 'string' ? data.icon : '',
      // GOO-438: `|| undefined` (not a hex) — absent lets the theme decide. A truthy
      // non-string must not reach the renderer as a colour.
      accentColor: typeof data.accentColor === 'string' && data.accentColor ? data.accentColor : undefined,
      detailBody: typeof data.detailBody === 'string' ? data.detailBody : undefined,
      priority: typeof data.priority === 'number' ? data.priority : 0,
      // Same rule as toFSInsight: a read this session outranks a server row fetched before
      // the write landed, so a refresh must not revert the badge the user just cleared.
      isRead: data.isRead === true || locallyReadInsightIds.has(d.id),
      createdAt: dateFromTimestamp(data.createdAt),
      // The legacy Firestore path has no insight_entries equivalent, so insights
      // there simply carry no evidence and render as they always have.
      evidence: [],
      parts: [],
    });
  });
  return insights;
}
