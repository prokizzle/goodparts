import type { Insight, JournalEntry } from '../data/model';
import type { FSEntry, FSInsight, FSMention, FSPart } from './journalStoreTypes';
import { locallyReadInsightIds } from './journalStoreHelpers';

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
