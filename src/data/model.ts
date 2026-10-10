// GoodParts V2 — Data model
import type { UnsentLetterAddresseeKind } from '../services/unsentLetterAddressee';
import type { ReflectSubjectRef } from './reflectSubject';

/**
 * An unsent letter's addressee as stored on its entry (GOO-786, read back by GOO-787): the kind,
 * the name snapshot the server took, and the roster id it named, if any. Never a delivery field:
 * a letter is private and never sent (backend decision 019).
 */
export interface EntryLetter {
  kind: UnsentLetterAddresseeKind;
  /** The roster name when the letter named an id, the typed name otherwise. Absent for a self kind. */
  name?: string;
  partId?: string;
  personId?: string;
}

export interface JournalEntry {
  id: string;
  transcript: string;
  status: string;
  title?: string;
  partsCount: number;
  parts?: Array<{ name: string; roleCategory: string }>;
  createdAt?: Date;
  /** Raw DB created_at (full timestamptz precision) — the feed's pagination
   *  cursor. A JS Date only keeps milliseconds, so the string is kept verbatim
   *  to avoid skipping sub-millisecond neighbours in `.lt(created_at, cursor)`. */
  createdAtIso?: string;
  updatedAt?: Date;
  analysis?: {
    mood?: { primary?: string };
    themes?: string[];
    summary?: string;
    /** The entry's IFS reflection (GOO-763), written by the worker beside the neutral summary.
     *  Absent for older entries, crisis entries, and entries with no part to reflect on. */
    reflection?: string;
  };
  analysisError?: string;
  /** Set only for an unsent letter (GOO-787). */
  letter?: EntryLetter;
  /** `entries.source`: 'take' or 'import' (GOO-620). Absent when the read did not select it. The
   *  Insights tab counts enriched takes toward the worker's eligibility bar (GOO-1007). */
  source?: string;
  /** `entries.occurred_at`: when an import says the writing happened. Absent for a take. */
  occurredAt?: Date;
  /** `entries.deleting_at`: a begun delete's stamp, left on purpose after a 'kept' answer so the
   *  delete can be retried (GOO-1040). Absent when unstamped or on a database before the column. */
  deletingAt?: Date;
  /** `entries.client_submit_key` and `audio_object_key`: the keys a take was admitted under. A
   *  confirmed delete links this phone's held takes to the entry by them (GOO-1040). The audio key
   *  carries the account's uid: kept in memory, never reported. */
  clientSubmitKey?: string;
  audioObjectKey?: string;
  /** What the entry is about (`entries.subject_kind` / `subject_id`), set only when it names
   *  something. Home reads it to retire the day's part or person card once answered (GOO-910). */
  subject?: ReflectSubjectRef;
}

export interface Part {
  id: string;
  name: string;
  canonicalName: string;
  roleCategory: string;
  frequency: number;
  firstSeen?: Date;
  lastSeen?: Date;
  description?: string;
  /** Cumulative LLM profile synthesized across all entries (vs latest-only description). */
  summary?: string;
  /** Server-supplied accent hex, or null when the backend hasn't assigned one.
   *  GOO-437: the client must NOT fill this at load time — render sites fall
   *  back through the theme (`part.color || roles[...].color`) so dark mode
   *  can recolor parts the server left unpainted. */
  color: string | null;
}

export interface Mention {
  id: string;
  name: string;
  canonicalName?: string;
  type: 'person' | 'pet' | 'place' | 'situation' | 'scenario';
  /** The detected relationship to the speaker (e.g. parent, coworker, friend) — a
   *  free-text subtype from the person-detection pipeline (GOO-320). */
  relationship?: string;
  /** How the speaker feels toward this person: -1 (tense) .. 1 (warm) (GOO-331). */
  valence?: number;
  frequency?: number;
  firstMentioned?: Date;
  lastMentioned?: Date;
  summary?: string;
}

/** A past entry an insight was drawn from — the evidence behind the claim. */
export interface InsightEvidenceEntry {
  id: string;
  title?: string;
  summary?: string;
  createdAt?: Date;
}

/** A part the model explicitly cited while producing an insight. */
export interface InsightPartReference {
  id: string;
  name: string;
  roleCategory: string;
}

export interface Insight {
  id: string;
  type: string;
  title: string;
  body: string;
  /** Expanded reflection for the detail screen. Missing on legacy/sparse rows. */
  detailBody?: string;
  priority: number;
  accentColor?: string;
  icon?: string;
  isRead: boolean;
  createdAt?: Date;
  /** The entries the model cited when it made this claim. Empty when it cited none. */
  evidence: InsightEvidenceEntry[];
  /** Parts the model explicitly cited. Empty when it cited none. */
  parts: InsightPartReference[];
}
