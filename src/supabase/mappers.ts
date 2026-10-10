// Pure mappers: Supabase (snake_case Postgres) rows → the app's model types.
// Kept separate from the network client so they're unit-testable + covered.

import { UNSENT_LETTER_ADDRESSEE_KINDS, type UnsentLetterAddresseeKind } from '../services/unsentLetterAddressee';
import type { ReflectSubjectKind, ReflectSubjectRef } from '../data/reflectSubject';
import type {
  EntryLetter,
  JournalEntry,
  Part,
  Mention,
  Insight,
  InsightEvidenceEntry,
  InsightPartReference,
} from '../data/model';

export interface EntryRow {
  id: string;
  transcript: string;
  cleaned_transcript: string | null;
  status: string;
  analysis_error: string | null;
  title: string | null;
  mood_primary: string | null;
  themes: string[] | null;
  summary: string | null;
  /** GOO-763. Optional: selects written before the column existed do not carry it. */
  reflection?: string | null;
  created_at: string | null;
  updated_at: string | null;
  // Embedded from supabase-js: one row per entry_parts link, each carrying its
  // linked part's role (null when the part was deleted — FK SET NULL). Drives
  // both partsCount (row count) and per-entry role filtering.
  entry_parts?: { parts: { role_category: string; name: string } | null }[] | null;
  /** GOO-786/787. Optional: a select that falls back without them (or predates them) omits them. */
  letter_kind?: string | null;
  letter_part_id?: string | null;
  letter_person_id?: string | null;
  letter_addressee_name?: string | null;
  /** GOO-375's subject reference; read for GOO-910. Optional, as a select may omit it. */
  subject_kind?: string | null;
  subject_id?: string | null;
  /** GOO-620's provenance; read for GOO-1007. Optional, as a select may omit them. */
  source?: string | null;
  occurred_at?: string | null;
  /** The keys a take is admitted under (GOO-1040 links a held take by them). Optional, as a select may omit them. */
  client_submit_key?: string | null;
  audio_object_key?: string | null;
  /** GOO-1040's delete stamp. Optional: a database before the column, or a narrower select, omits it. */
  deleting_at?: string | null;
}

/** The letter columns of an entries row, as a read that wants to know a letter's addressee. */
export type EntryLetterColumns = Pick<
  EntryRow,
  'letter_kind' | 'letter_part_id' | 'letter_person_id' | 'letter_addressee_name'
>;

function isLetterKind(value: unknown): value is UnsentLetterAddresseeKind {
  return (UNSENT_LETTER_ADDRESSEE_KINDS as readonly unknown[]).includes(value);
}

/**
 * An entry's unsent letter (GOO-787), or undefined for a plain take. A kind this bundle does not
 * know reads as a plain take rather than a letter it cannot label. Empty strings are absent.
 */
export function rowToLetter(r: EntryLetterColumns): EntryLetter | undefined {
  if (!isLetterKind(r.letter_kind)) return undefined;
  return {
    kind: r.letter_kind,
    ...(r.letter_addressee_name ? { name: r.letter_addressee_name } : {}),
    ...(r.letter_part_id ? { partId: r.letter_part_id } : {}),
    ...(r.letter_person_id ? { personId: r.letter_person_id } : {}),
  };
}

export interface PartRow {
  id: string;
  name: string;
  canonical_name: string;
  role_category: string;
  description: string | null;
  summary: string | null;
  frequency: number | null;
  color: string | null;
  first_seen: string | null;
  last_seen: string | null;
}

export interface PersonRow {
  id: string;
  name: string;
  canonical_name: string | null;
  relationship: string | null;
  // Optional at the type level so a query or row shape that omits kind stays valid;
  // normalizeMentionKind then reads the historical 'person' default. The backend
  // column is NOT NULL DEFAULT 'person' (backend-first rollout), so a *selected* kind
  // is always present — this only tolerates shapes that leave it out (GOO-328).
  kind?: string | null;
  valence: number | null;
  frequency: number | null;
  summary: string | null;
  first_mentioned: string | null;
  last_mentioned: string | null;
}

export interface InsightRow {
  id: string;
  type: string;
  title: string;
  body: string;
  detail_body?: string | null;
  icon: string | null;
  accent_color: string | null;
  priority: number | null;
  is_read: boolean;
  created_at: string | null;
  expires_at: string | null;
  // Embedded from supabase-js: one row per insight_entries link, each carrying the
  // cited entry (null when that entry was deleted between query and read).
  insight_entries?: { entries: InsightEvidenceRow | null }[] | null;
  insight_parts?: { parts: InsightPartRow | null }[] | null;
}

export interface InsightPartRow {
  id: string;
  name: string;
  role_category: string;
}

export interface InsightEvidenceRow {
  id: string;
  title: string | null;
  summary: string | null;
  created_at: string | null;
}

function toDate(value: string | null): Date | undefined {
  return value ? new Date(value) : undefined;
}

export function rowToEntry(r: EntryRow): JournalEntry {
  const links = r.entry_parts ?? [];
  // Per-entry parts drive the role filter pills; skip links whose part was
  // deleted (parts === null). Lowercase to match the RoleKey filter values.
  const parts = links
    .map((link) => link.parts)
    .filter((p): p is { role_category: string; name: string } => p != null)
    .map((p) => ({ name: p.name, roleCategory: (p.role_category || 'unknown').toLowerCase() }));
  return {
    id: r.id,
    transcript: r.cleaned_transcript ?? r.transcript,
    status: r.status || 'unknown',
    title: r.title ?? undefined,
    partsCount: links.length,
    parts: parts.length > 0 ? parts : undefined,
    createdAt: toDate(r.created_at),
    // Keep the raw string for the pagination cursor (full timestamptz precision).
    createdAtIso: r.created_at ?? undefined,
    updatedAt: toDate(r.updated_at),
    analysis:
      r.mood_primary || r.summary || r.reflection || (r.themes && r.themes.length > 0)
        ? {
            mood: r.mood_primary ? { primary: r.mood_primary } : undefined,
            themes: r.themes ?? undefined,
            summary: r.summary ?? undefined,
            ...(r.reflection ? { reflection: r.reflection } : {}),
          }
        : undefined,
    analysisError: r.analysis_error ?? undefined,
    ...letterField(r),
    ...subjectField(r),
    ...(r.source ? { source: r.source } : {}),
    ...(r.occurred_at ? { occurredAt: toDate(r.occurred_at) } : {}),
    ...(r.deleting_at ? { deletingAt: toDate(r.deleting_at) } : {}),
    ...(r.client_submit_key ? { clientSubmitKey: r.client_submit_key } : {}),
    ...(r.audio_object_key ? { audioObjectKey: r.audio_object_key } : {}),
  };
}

// A Set rather than an object literal: the kind is server data, and an object would answer
// 'constructor' with something truthy (see reflectSubject's PROMPT_TARGET_SUBJECT_KINDS).
const SUBJECT_KINDS: ReadonlySet<string> = new Set<ReflectSubjectKind>(['insight', 'part', 'mention', 'entry']);

/** The entry's subject, both halves or none (the database's own constraint), and only a kind this
 *  bundle knows. */
function subjectField(r: Pick<EntryRow, 'subject_kind' | 'subject_id'>): { subject?: ReflectSubjectRef } {
  const kind = r.subject_kind;
  if (!kind || !r.subject_id || !SUBJECT_KINDS.has(kind)) return {};
  return { subject: { kind: kind as ReflectSubjectKind, id: r.subject_id } };
}

function letterField(r: EntryLetterColumns): { letter?: EntryLetter } {
  const letter = rowToLetter(r);
  return letter ? { letter } : {};
}

export function rowToPart(r: PartRow): Part {
  const role = (r.role_category || 'unknown').toLowerCase();
  return {
    id: r.id,
    name: r.name,
    canonicalName: r.canonical_name,
    roleCategory: role,
    frequency: r.frequency ?? 0,
    description: r.description ?? undefined,
    summary: r.summary ?? undefined,
    // GOO-437: server-supplied color or null — NEVER a client-derived hex. The
    // old `|| roleCategoryToColor(role)` baked the light palette into the model
    // at load time, so a theme switch could not recolor rows already in memory;
    // render sites now fall back through the theme instead. `||` (not `??`) so
    // an empty-string color also reads as absent.
    color: r.color || null,
    firstSeen: toDate(r.first_seen),
    lastSeen: toDate(r.last_seen),
  };
}

/** Coerce the backend's persons.kind to a Mention.type. The allowlist names the
 *  known server kinds: 'pet'/'place' (GOO-328) and 'situation' (GOO-461, the
 *  mention_kind enum in the feeling-mindful-supabase repo). Anything else —
 *  legacy pre-kind rows, and any enum value newer than this client — degrades
 *  to 'person', the historical default, on purpose: an old client shows a new
 *  kind as a plain person mention rather than crashing or hiding it. ('scenario'
 *  is not a server value; it exists only on the legacy Firestore path.) */
export function normalizeMentionKind(kind: string | null | undefined): Mention['type'] {
  const k = kind?.trim().toLowerCase();
  return k === 'pet' || k === 'place' || k === 'situation' ? k : 'person';
}

export function rowToMention(r: PersonRow): Mention {
  return {
    id: r.id,
    name: r.name,
    canonicalName: r.canonical_name ?? undefined,
    type: normalizeMentionKind(r.kind),
    relationship: r.relationship?.trim() || undefined,
    valence: typeof r.valence === 'number' ? r.valence : undefined,
    frequency: r.frequency ?? undefined,
    summary: r.summary ?? undefined,
    firstMentioned: toDate(r.first_mentioned),
    lastMentioned: toDate(r.last_mentioned),
  };
}

export function rowToInsight(r: InsightRow): Insight {
  return {
    id: r.id,
    type: r.type,
    title: r.title,
    body: r.body,
    detailBody: r.detail_body?.trim() || undefined,
    priority: r.priority ?? 0,
    accentColor: r.accent_color ?? undefined,
    icon: r.icon ?? undefined,
    isRead: r.is_read,
    createdAt: toDate(r.created_at),
    evidence: rowToInsightEvidence(r.insight_entries),
    parts: rowToInsightParts(r.insight_parts),
  };
}

function rowToInsightParts(
  links: { parts: InsightPartRow | null }[] | null | undefined,
): InsightPartReference[] {
  const byId = new Map<string, InsightPartReference>();
  for (const link of links ?? []) {
    const part = link.parts;
    if (!part || byId.has(part.id)) continue;
    byId.set(part.id, {
      id: part.id,
      name: part.name,
      roleCategory: (part.role_category || 'unknown').toLowerCase(),
    });
  }
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The cited entries behind an insight, newest first.
 *
 * The join returns rows in no guaranteed order, and the user reads these as a small
 * chronology of the claim ("March, then May"), so the sort is part of the meaning rather
 * than cosmetic. Links whose entry has been deleted are dropped instead of rendered blank.
 */
function rowToInsightEvidence(
  links: { entries: InsightEvidenceRow | null }[] | null | undefined,
): InsightEvidenceEntry[] {
  const byId = new Map<string, InsightEvidenceEntry>();
  for (const link of links ?? []) {
    const e = link.entries;
    if (!e || byId.has(e.id)) continue;
    byId.set(e.id, {
      id: e.id,
      title: e.title ?? undefined,
      summary: e.summary ?? undefined,
      createdAt: toDate(e.created_at),
    });
  }
  // Undated evidence sorts last as a stated rule rather than as a side effect of
  // arithmetic. Substituting 0 for a missing date only works while every real
  // timestamp is post-1970, and substituting -Infinity yields NaN once two undated
  // entries are compared with each other.
  return [...byId.values()].sort((a, b) => {
    const at = a.createdAt?.getTime();
    const bt = b.createdAt?.getTime();
    if (at === undefined) return bt === undefined ? 0 : 1;
    if (bt === undefined) return -1;
    return bt - at;
  });
}

/** Whether an insight is still active (expired insights must not be shown). */
export function isInsightActive(r: InsightRow, now: Date = new Date()): boolean {
  return r.expires_at == null || new Date(r.expires_at).getTime() > now.getTime();
}
