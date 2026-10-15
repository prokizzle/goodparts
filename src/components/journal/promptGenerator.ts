// Personalized journaling prompts woven from the user's own IFS parts and the
// people/places they've mentioned. Pure + deterministic so the journal card and
// the prompt-library screen show the same set, and the daily pick is stable.

import { promptTargetSubject } from '../../data/reflectSubject';
import type { ReflectSubjectRef } from '../../data/reflectSubject';
import { ARCHETYPE_QUESTIONS, FOCUS_QUESTIONS, GENERAL_QUESTIONS, archetypeSlug } from './seedQuestionPool';

export interface GeneratedPrompt {
  id: string;
  text: string;
  source: 'part' | 'person' | 'general';
  /** The part or person this prompt names, so a take answering it is stored against that
   *  record. Null for seed and general prompts: the seed comes from an onboarding archetype,
   *  which is never a real part. */
  subject: ReflectSubjectRef | null;
}

export interface PromptPart {
  id: string;
  name?: string;
  roleCategory?: string;
}

export interface PromptPerson {
  id: string;
  name?: string;
}

// The onboarding "What brought you here?" taxonomy. promptGenerator is the single
// definitional owner of every focus symbol (FocusKey, FocusOption, FOCUS_OPTIONS,
// FOCUS_TEMPLATES) so the focus keys, labels, and templates stay cohesive in one
// fully-covered module. Downstream: onboardingProfile imports
// `type FocusKey` only; onboardingCopy re-exports FOCUS_OPTIONS for the UI — so
// nothing here may import either of those back. (`data/reflectSubject` is a runtime
// leaf: its only import is a type, so it cannot close a cycle through this module.
// `seedQuestionPool` imports only `type FocusKey` back, which is erased at runtime.)
export type FocusKey = 'stress' | 'relationships' | 'self' | 'habits';

export interface FocusOption {
  key: FocusKey;
  label: string;
}

export const FOCUS_OPTIONS: readonly FocusOption[] = [
  { key: 'stress', label: 'Stress & overwhelm' },
  { key: 'relationships', label: 'Relationships' },
  { key: 'self', label: 'Understanding myself' },
  { key: 'habits', label: 'Habits & patterns' },
];

const FOCUS_KEYS = new Set<string>(FOCUS_OPTIONS.map((o) => o.key));

/** Runtime guard for a FocusKey — validates persisted/external values (e.g. a
 * corrupt or stale AsyncStorage payload) before they gate seeding or reach the
 * backend. Non-strings and unknown keys are rejected. */
export function isFocusKey(value: unknown): value is FocusKey {
  return typeof value === 'string' && FOCUS_KEYS.has(value);
}

// The focus sets of the approved seed pool (GOO-1115, seedQuestionPool). Standalone questions,
// with no name interpolation unlike PART_TEMPLATES / PERSON_TEMPLATES. Record enforces
// exhaustiveness over FocusKey at compile time.
export const FOCUS_TEMPLATES: Record<FocusKey, readonly string[]> = FOCUS_QUESTIONS;

/**
 * A transient onboarding seed for the first prompts, before any entry exists.
 * Kept structurally minimal (NOT typed as OnboardingProfile) so promptGenerator
 * never imports onboardingProfile — OnboardingProfile is a superset and is
 * assignable here, so callers pass the persisted profile object directly.
 */
export interface PromptSeed {
  firstPart: string | null;
  focus: FocusKey | null;
}

// The general pool, for every user (GOO-1115): the tail of every prompt list, and a brand-new
// user's nudge before any part or person is named.
export const GENERAL_PROMPTS: readonly string[] = GENERAL_QUESTIONS;

/**
 * How much of the general pool the tail holds once a part or person is named: the four the pool
 * had before GOO-1115. All ten would halve how often the daily pick names one of the user's own.
 */
const GENERAL_TAIL_WITH_SUBJECTS = 4;

const PART_TEMPLATES: ReadonlyArray<(name: string) => string> = [
  (n) => `What is ${n} trying to protect you from?`,
  (n) => `When did ${n} show up recently, and what set it off?`,
  (n) => `If ${n} could speak, what would it say it needs?`,
];

const PERSON_TEMPLATES: ReadonlyArray<(name: string) => string> = [
  (n) => `What's alive in your relationship with ${n} right now?`,
  (n) => `When you think of ${n}, which part of you stirs?`,
];

type SubjectPromptSource = Exclude<GeneratedPrompt['source'], 'general'>;
type SubjectPromptKind = Extract<ReflectSubjectRef['kind'], 'part' | 'mention'>;

interface SubjectPromptDefinition {
  source: SubjectPromptSource;
  subjectKind: SubjectPromptKind;
  templates: ReadonlyArray<(name: string) => string>;
}

/**
 * Adds the one local prompt each named subject contributes. Parts and people differ
 * only in their template set and persisted subject vocabulary; keeping that mapping
 * together prevents either path from drifting in id, source, or subject assembly.
 */
function appendSubjectPrompts<T extends { id: string; name?: string }>(
  out: GeneratedPrompt[],
  subjects: readonly T[],
  definition: SubjectPromptDefinition,
): void {
  subjects.forEach((subject) => {
    const name = (subject.name ?? '').trim();
    if (!name) return;
    const template = templateFor(definition.templates, subject.id);
    out.push({
      id: `${definition.source}:${subject.id}`,
      text: template(name),
      source: definition.source,
      subject: { kind: definition.subjectKind, id: subject.id },
    });
  });
}

/**
 * A 32-bit FNV-1a hash of `text`, finished with murmur3's fmix32. Not for security: it only has
 * to spread ids evenly and give the same number for the same text on every device and every
 * launch, which `Math.random` and object identity cannot.
 *
 * The finalizer is there because plain FNV-1a barely mixes the last characters into the high
 * bits, and the general and seed ids ('general:0'..'general:3') differ only in their last one: their
 * day ranks moved together, so the four general prompts won about a third of the days instead of
 * their share. fmix32 is a bijection, so it adds no collisions.
 */
function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return hash >>> 0;
}

/**
 * The template a subject gets, chosen from its id (GOO-910). It used to be the subject's index in
 * the frequency-sorted list, so a take that moved a person up the list changed the wording of
 * their question, and two people tied on frequency swapped wordings whenever Postgres returned the
 * tie the other way round.
 */
function templateFor<T>(templates: readonly T[], id: string): T {
  return templates[stableHash(id) % templates.length];
}

/**
 * Build the prompt library from the user's parts + people. One prompt per part
 * and per person (the template chosen from its id for variety, see templateFor), followed by the
 * general fallback prompts. Entries with blank names are skipped. The order is parts, then
 * people, as given; the daily pick does not depend on it (see pickPrompt).
 *
 * `seed` is an OPTIONAL, NULLABLE onboarding fallback (both `undefined` and
 * `null` mean "no seed"). Real parts/people always win: seed prompts are emitted
 * ONLY when no named part and no named person yielded a prompt AND a seed is
 * supplied that holds at least one answer. In that branch the order is the
 * archetype set (Someone else's for a null or unknown first part), then the focus
 * set when there is a focus, then the general tail. The general tail is always
 * appended: all of GENERAL_PROMPTS with no part or person, its first four otherwise. The seed self-retires the moment real
 * parts (or serverPrompts) exist.
 */
export function generatePrompts(
  parts: readonly PromptPart[],
  people: readonly PromptPerson[],
  seed?: PromptSeed | null,
): GeneratedPrompt[] {
  const out: GeneratedPrompt[] = [];

  appendSubjectPrompts(out, parts, {
    source: 'part',
    subjectKind: 'part',
    templates: PART_TEMPLATES,
  });
  appendSubjectPrompts(out, people, {
    source: 'person',
    subjectKind: 'mention',
    templates: PERSON_TEMPLATES,
  });

  const hasSubjects = out.length > 0;

  // Onboarding seed fallback — only when the real parts→people templating above produced nothing.
  // The approved pool (GOO-1115): no question names the archetype, so it never reads as a part the
  // app has found. Ids are the set and the index, append-only, and never clash with real
  // `part:<id>` / `person:<id>` / `general:<i>` ids.
  // A profile with neither answer is what the device reads before onboarding saves one (or after a
  // skip on the first question): no seed, or every new device would get Someone else's set.
  const focus = seed && isFocusKey(seed.focus) ? seed.focus : null;
  if (!hasSubjects && seed && ((seed.firstPart ?? '').trim() || focus)) {
    const slug = archetypeSlug(seed.firstPart);
    ARCHETYPE_QUESTIONS[slug].forEach((text, i) => {
      out.push({ id: `seed:arch:${slug}:${i}`, text, source: 'general', subject: null });
    });
    // `focus` was checked above rather than indexed inline: a persisted value that isn't a known
    // key (external AsyncStorage corruption, or a future rename leaving a stale value) would make
    // the lookup `undefined` and throw during the journal render. Keeping generatePrompts total
    // (never throws on any input) preserves onboardingProfile's "never throws" read contract.
    if (focus) {
      FOCUS_QUESTIONS[focus].forEach((text, i) => {
        out.push({ id: `seed:focus:${focus}:${i}`, text, source: 'general', subject: null });
      });
    }
  }

  const generalTail = hasSubjects ? GENERAL_PROMPTS.slice(0, GENERAL_TAIL_WITH_SUBJECTS) : GENERAL_PROMPTS;
  generalTail.forEach((text, i) => {
    out.push({ id: `general:${i}`, text, source: 'general', subject: null });
  });

  return out;
}

/** An id saved before GOO-1115: `seed:focus:<i>`, from the two-question focus sets. */
const LEGACY_FOCUS_ID = /^seed:focus:(\d+)$/;

/**
 * The prompt an id names in `pool`, including the ids 1.0.2 and 1.0.3 saved for the chosen first
 * question (GOO-1115): `seed:part`, the old first-part question, opens the archetype set's first
 * question, and `seed:focus:<i>` opens the same place in the focus set. `general:<i>` ids are still
 * general ids. Undefined when the pool holds no such prompt (real parts have replaced the seed).
 */
export function findPromptById(pool: readonly GeneratedPrompt[], id: string): GeneratedPrompt | undefined {
  const exact = pool.find((p) => p.id === id);
  if (exact) return exact;
  if (id === 'seed:part') return pool.find((p) => /^seed:arch:[a-z-]+:0$/.test(p.id));
  const legacyFocus = LEGACY_FOCUS_ID.exec(id);
  if (legacyFocus) return pool.find((p) => new RegExp(`^seed:focus:[a-z]+:${legacyFocus[1]}$`).test(p.id));
  return undefined;
}

/** What the daily pick ranks a prompt by: the part or person it names, else its own id. */
function pickKey(prompt: GeneratedPrompt): string {
  return prompt.subject ? `${prompt.subject.kind}:${prompt.subject.id}` : prompt.id;
}

/**
 * The day's prompt: of all the prompts, the one whose key hashes lowest together with the day
 * (GOO-910). Stable within the day, different from one day to the next, and independent of the
 * order `prompts` arrives in. Tolerates an empty list, and negative or fractional days.
 *
 * Why the lowest hash and not `prompts[day % length]`, as it was: the index made the pick a
 * function of the list's ORDER and LENGTH. The parts and mentions come back sorted by frequency,
 * a take raises its subject's frequency, and ties come back in no fixed order, so the same day's
 * index landed on another person after a take, and on the first person again after the next one.
 * Sorting by id first would fix the order, but not the length: a new part or person, or a merge,
 * still shifts every index after it. The lowest hash ignores both. Each prompt's rank for the day
 * is its own, so reordering changes nothing, and a prompt joining the pool moves the pick only if
 * that prompt itself ranks lowest; one leaving moves it only if it was the pick.
 *
 * Known limit: the store loads only the 20 most frequent parts and the 20 most frequent mentions
 * (loadAll). A take that lifts another subject into a top 20 pushes the 20th out, and if that one
 * was the day's pick, the card moves to another subject mid-day. Never to one answered today, but
 * the wording is only stable within the day for as long as its subject stays in the pool.
 */
export function pickPrompt(
  prompts: readonly GeneratedPrompt[],
  seed: number,
): GeneratedPrompt | undefined {
  const day = Math.trunc(seed);
  let best: GeneratedPrompt | undefined;
  let bestRank = Infinity;
  let bestKey = '';
  for (const prompt of prompts) {
    const key = pickKey(prompt);
    const rank = stableHash(`${day}|${key}`);
    // Two keys with the same hash: the lower key wins, so the order still cannot matter.
    if (rank < bestRank || (rank === bestRank && key < bestKey)) {
      best = prompt;
      bestRank = rank;
      bestKey = key;
    }
  }
  return best;
}

export interface PromptOption {
  /** The server-prompt id, or null for a locally-generated prompt (the daily
   *  fallback, or the first-session prompt of GOO-379 when it is built here rather
   *  than by the server). A server-prompt id is attached to the take so the server
   *  marks it answered + feeds it to analysis. */
  id: string | null;
  text: string;
  /**
   * What a take started from this option is ABOUT — stored on the entry as
   * subject_kind/subject_id (GOO-375's plumbing, reused here).
   *
   * The id above says which prompt was answered; this says which of the user's
   * things the answer is about. They are not the same fact and neither implies the
   * other: a prompt row is deleted once answered, while the part it named is the
   * thing every later surface groups the entry under. Null when the prompt names
   * nothing — a general or seed daily fallback, or a server prompt with no target.
   */
  subject: ReflectSubjectRef | null;
  /** Quote-back source, if this server prompt was built from earlier writing (GOO-757). */
  quoteBack?: { quotedSnippet: string; sourceEntryId: string };
}

/**
 * The fields of a server prompt this module reads. Structural rather than
 * `ServerPrompt` so `supabase/journal` (coverage-excluded, and the store's
 * dependency) is not pulled into a pure module — and so a caller can pass the three
 * fields that matter without minting the other four.
 */
export interface PromptOptionSource {
  id: string;
  text: string;
  /** `prompts.target_kind` — 'part' | 'person', or null for an untargeted prompt. */
  targetKind?: string | null;
  targetId?: string | null;
  payload?: {
    source?: string;
    quotedSnippet?: string;
    sourceEntryId?: string;
  } | null;
}

/**
 * The ordered prompt options for the home tab's prompt list, one card each (the
 * order GOO-316 set for the swipe pager the list replaced): the
 * record-answerable server prompts (callers pass them priority-ordered) followed
 * by the daily reflective fallback. The fallback is always included, so there is
 * at least one option, and options[0] is the top-ranked prompt, listed first.
 * The fallback arrives whole, text and subject together, because the daily prompt can
 * name a part or person and a take answering it belongs to that record (GOO-716).
 *
 * `lead`, when present, is promoted to options[0] — the first-session prompt of
 * GOO-379, which has to outrank priority because priority ranks prompts against each
 * other and knows nothing about it being someone's first day. A lead that IS one of
 * the server prompts is moved rather than duplicated (matched by id); a
 * locally-built lead carries a null id, which no server prompt has, so nothing is
 * dropped in that case. Absent (the overwhelmingly common case, and every case after
 * the first entry) the result is exactly what it was before — the list simply starts
 * with the top-ranked prompt, with no gap where a lead would have been.
 */
export function buildPromptOptions(
  serverPrompts: readonly PromptOptionSource[],
  fallback: { text: string; subject: ReflectSubjectRef | null },
  lead?: PromptOption | null,
): PromptOption[] {
  const rest = serverPrompts
    .filter((p) => !lead || p.id !== lead.id)
    .map((p) => ({
      id: p.id,
      text: p.text,
      // Every option carries its own subject, not just the lead: a targeted prompt
      // is a targeted prompt whenever it is answered, and attaching the reference
      // only to the promoted one would make the same prompt save differently
      // depending on which day it was tapped.
      subject: promptTargetSubject(p.targetKind, p.targetId),
      ...(p.payload?.source === 'quote_back' && p.payload.quotedSnippet && p.payload.sourceEntryId
        ? { quoteBack: { quotedSnippet: p.payload.quotedSnippet, sourceEntryId: p.payload.sourceEntryId } }
        : {}),
    }));
  return [
    ...(lead ? [lead] : []),
    ...rest,
    { id: null, text: fallback.text, subject: fallback.subject },
  ];
}

/**
 * Prompt `type` values a *recording* answers — `reflect` / `gap_fill` / `enrich`.
 * The home tab's prompt list must surface ONLY these. `disambiguate` (merge duplicate
 * parts) and `rename` (GOO-296) prompts are acted on from the Parts screen, not
 * by recording an entry, so they must never reach a prompt card. An ALLOWLIST (rather
 * than the old `!== 'disambiguate'` denylist) keeps any current or future
 * non-record-answerable type out even when its priority outranks a reflect prompt.
 */
export const RECORD_ANSWERABLE_PROMPT_TYPES = ['reflect', 'gap_fill', 'enrich'] as const;

const RECORD_ANSWERABLE_SET = new Set<string>(RECORD_ANSWERABLE_PROMPT_TYPES);

/**
 * Keep only the prompts a recording can answer (see
 * RECORD_ANSWERABLE_PROMPT_TYPES), preserving input order. Total — tolerates
 * unknown `type` values (dropped) and an empty list.
 */
export function filterRecordAnswerablePrompts<T extends { type: string }>(
  prompts: readonly T[],
): T[] {
  return prompts.filter((p) => RECORD_ANSWERABLE_SET.has(p.type));
}

/**
 * Drop the prompts a pending take has answered. The server keeps a prompt open until
 * submit_entry or submit_audio_entry runs, after the take's background transcription or upload,
 * so every prompts reload in that window still returns it, and offering it would invite a second
 * Record and a duplicate answer (GOO-730). Keyed to the pending cards: a card lives exactly as
 * long as its take is unsubmitted and is replayed on relaunch, and removing it (saved, discarded,
 * dismissed) is what offers the prompt again.
 */
export function withoutPendingTakePrompts<T extends { id: string }>(
  prompts: readonly T[],
  pending: readonly { promptId: string | null }[],
): T[] {
  const answered = new Set(pending.map((p) => p.promptId));
  return prompts.filter((p) => !answered.has(p.id));
}
