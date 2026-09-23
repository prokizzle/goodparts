/**
 * What a reflection is about (GOO-375).
 *
 * Reflecting started as an insight-only surface (GOO-317): `RecordModal` took an
 * `Insight | null` and `recordingSheetState` gated on "the insight modal owns the
 * screen". Everything the modal actually needs from an insight is an eyebrow, a
 * heading and a line of body — so the type it should take is that, not one of the
 * four persisted entities that can supply it. A selected trailhead is a local display
 * subject that persists against its containing entry or insight.
 *
 * A discriminated union rather than a pre-flattened `{ eyebrow, heading, body }`:
 * the modal needs the kind and id to attach the take to a subject server-side, and
 * flattening at the call site would leave four places deciding
 * what a part's eyebrow says.
 *
 * Lives in `data/` beside `model.ts` rather than in `components/recording/`
 * because the entry points that construct one (parts, mentions, entry detail) have
 * no other reason to import from the recording feature.
 */

import type { Insight } from './model';

// The constructors below take the minimal shape each one READS rather than the full
// model type. The detail screens hold looser local shapes (FSPart, FSEntry — Firestore
// documents whose numeric fields are optional), and widening these to accept the model
// only would force a cast at every call site to satisfy fields none of this code touches.

export type ReflectSubject =
  | { kind: 'insight'; id: string; title: string; body: string; accentColor?: string; type: string }
  | { kind: 'part'; id: string; name: string; summary: string | null }
  | { kind: 'mention'; id: string; name: string; summary: string | null }
  | { kind: 'entry'; id: string; title: string | null; excerpt: string }
  | { kind: 'trailhead'; parentKind: 'entry' | 'insight'; parentId: string; phrase: string };

/** The four `subject_kind` values `submit_entry` accepts. */
export type ReflectSubjectKind = 'insight' | 'part' | 'mention' | 'entry';

/**
 * How the modal renders a subject: an eyebrow, a heading, and a supporting line.
 *
 * `body` is nullable because a part or a mention may have no summary yet — a part
 * detected in a single entry often does not. The modal drops the line rather than
 * showing an empty one.
 */
export interface ReflectSubjectPresentation {
  eyebrow: string;
  heading: string;
  body: string | null;
  /** Colour for the eyebrow. Undefined = the theme accent. */
  accentColor?: string;
}

/** Fallback heading for an entry with no title (the pipeline titles entries, but
 *  a reflection can be opened before that stage has run). */
const UNTITLED_ENTRY = 'This entry';

/**
 * Copy for a subject.
 *
 * The headings deliberately name the subject and stop. Nothing here tells the user
 * what to feel about it — for a part especially, anything shaped like "work through
 * The Caretaker" frames the part as a problem to be solved, which is the opposite of
 * how IFS treats one.
 */
export function reflectSubjectPresentation(subject: ReflectSubject): ReflectSubjectPresentation {
  switch (subject.kind) {
    case 'insight':
      return {
        eyebrow: subject.type.toUpperCase(),
        heading: subject.title,
        body: subject.body,
        accentColor: subject.accentColor,
      };
    case 'part':
      return { eyebrow: 'PART', heading: subject.name, body: subject.summary };
    case 'mention':
      return { eyebrow: 'MENTION', heading: subject.name, body: subject.summary };
    case 'entry':
      return {
        eyebrow: 'ENTRY',
        heading: subject.title || UNTITLED_ENTRY,
        body: subject.excerpt || null,
      };
    case 'trailhead':
      return { eyebrow: 'TRAILHEAD', heading: subject.phrase, body: null };
  }
}

/**
 * Accessibility label for a reflect control.
 *
 * One helper for every subject so the phrasing cannot drift between entry points —
 * "Reflect on X" reads the same whether X is a part or an entry, and a screen-reader
 * user moving between the two tabs hears one control, not a different label per entity.
 */
export function reflectSubjectAccessibilityLabel(subject: ReflectSubject): string {
  if (subject.kind === 'trailhead') return `Reflect on “${subject.phrase}”`;
  return `Reflect on ${reflectSubjectPresentation(subject).heading}`;
}

/**
 * The pair `submit_entry` stores on the entry (`p_subject_kind`, `p_subject_id`).
 *
 * Both-or-neither, matching the database constraint: a kind with no id names
 * nothing, and the server rejects one without the other.
 */
export interface ReflectSubjectRef {
  kind: ReflectSubjectKind;
  id: string;
}

export function reflectSubjectRef(subject: ReflectSubject | null): ReflectSubjectRef | null {
  if (!subject) return null;
  if (subject.kind === 'trailhead') return { kind: subject.parentKind, id: subject.parentId };
  return { kind: subject.kind, id: subject.id };
}

/** TextInput selection offsets are JavaScript string offsets (UTF-16 code units). */
export function selectedPhraseFromRange(text: string, start: number, end: number): string | null {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > text.length) {
    return null;
  }
  const phrase = text.slice(start, end).replace(/\s+/gu, ' ').trim();
  return phrase || null;
}

/** A trailhead is a local display subject; its persisted link stays on the parent entity. */
export function trailheadSubject(
  parent: { kind: 'entry' | 'insight'; id: string },
  phrase: string,
): Extract<ReflectSubject, { kind: 'trailhead' }> | null {
  const normalized = phrase.replace(/\s+/gu, ' ').trim();
  return normalized ? { kind: 'trailhead', parentKind: parent.kind, parentId: parent.id, phrase: normalized } : null;
}

/**
 * The two `prompts.target_kind` values that name something a recording can be ABOUT,
 * mapped to the `subject_kind` the entry stores.
 *
 * A Map rather than an object literal because the key is server data: a plain object
 * would answer `'constructor'` or `'toString'` with something truthy off Object.prototype
 * and hand that back as a subject kind. Same reasoning as promptGenerator's FOCUS_KEYS.
 *
 * The vocabularies agree on parts and disagree on people — the worker detects a `person`,
 * the client calls it a mention — so a translation has to exist somewhere. It exists here,
 * once, beside the type that defines the subject vocabulary, rather than at each surface
 * that reads a prompt's target.
 */
const PROMPT_TARGET_SUBJECT_KINDS = new Map<string, ReflectSubjectKind>([
  ['part', 'part'],
  ['person', 'mention'],
]);

/**
 * The subject a server prompt's target names (GOO-379), or null when it names nothing.
 *
 * `ServerPrompt` has carried `targetKind`/`targetId` all along and the record card threw
 * them away, so a take started from "What is the Caretaker protecting you from?" saved
 * with no idea which part it was about. This is the missing translation.
 *
 * Both halves are required, matching ReflectSubjectRef's both-or-neither contract: a kind
 * with no id names nothing, and the database rejects one column without the other. An
 * unmapped kind (a legacy null, or a target type a later worker adds) yields null rather
 * than being passed through — an unknown `subject_kind` would be rejected by the check
 * constraint on submit, turning a prompt the client merely does not understand into a
 * failed recording.
 */
export function promptTargetSubject(
  targetKind: string | null | undefined,
  targetId: string | null | undefined,
): ReflectSubjectRef | null {
  if (!targetKind || !targetId) return null;
  const kind = PROMPT_TARGET_SUBJECT_KINDS.get(targetKind);
  return kind ? { kind, id: targetId } : null;
}

// --- Constructors -----------------------------------------------------------
//
// One per entity, so the entry points do not each decide which field of a Part is
// the heading. They also pin the mapping in a covered .ts file: the screens that
// call them are .tsx and carry no coverage.

export function insightSubject(insight: Insight): ReflectSubject {
  return {
    kind: 'insight',
    id: insight.id,
    title: insight.title,
    body: insight.body,
    accentColor: insight.accentColor,
    type: insight.type,
  };
}

export function partSubject(part: {
  id: string;
  name: string;
  summary?: string | null;
  description?: string | null;
}): ReflectSubject {
  // `summary` is the cumulative profile and `description` the latest-entry one; prefer
  // the former, because a reflection is about the part as a whole rather than about
  // whichever entry mentioned it most recently.
  return { kind: 'part', id: part.id, name: part.name, summary: part.summary ?? part.description ?? null };
}

export function mentionSubject(mention: {
  id: string;
  name?: string | null;
  canonicalName?: string | null;
  summary?: string | null;
}): ReflectSubject {
  // Falls back to the canonical name for the same reason the mention screen's heading
  // does: a mention detected but never given a display name still has one of these.
  return {
    kind: 'mention',
    id: mention.id,
    name: mention.name || mention.canonicalName || 'This mention',
    summary: mention.summary ?? null,
  };
}

/** How much of a transcript stands in for an untitled entry. Long enough to
 *  recognise which entry it is, short enough not to become the screen. */
const ENTRY_EXCERPT_CHARS = 160;

export function entrySubject(entry: {
  id: string;
  transcript?: string | null;
  title?: string | null;
  analysis?: { summary?: string | null } | null;
}): ReflectSubject {
  const source = entry.analysis?.summary?.trim() || entry.transcript?.trim() || '';
  const excerpt =
    source.length > ENTRY_EXCERPT_CHARS ? `${source.slice(0, ENTRY_EXCERPT_CHARS).trimEnd()}…` : source;
  return { kind: 'entry', id: entry.id, title: entry.title ?? null, excerpt };
}
