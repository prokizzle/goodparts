/**
 * Whether a composed recall answer may be shown (GOO-789, under GOO-650).
 *
 * groundedRecall.ts (GOO-783) decides which of the user's records may back an answer. This gate
 * checks the answer a model wrote from them, and it fails closed: one bad cite rejects the whole
 * answer rather than being stripped, because stripping a cite leaves prose that still describes
 * the record it pointed at. Checks run in order:
 *
 *   1. `thin`: the selection had too little evidence, so nothing is shown whatever the answer
 *      holds.
 *   2. `malformed`: the answer failed the runtime shape check (it comes over the network).
 *   3. `uncited`: the answer cites nothing, so none of it is grounded.
 *   4. `foreign_cite`: a cite is not one of the selection's cite ids.
 *   5. `no_entry_cite`: every cite is a derived record (part, person, situation). Those are
 *      pipeline output and cannot carry an answer on their own (groundedRecall.ts), so at least
 *      one cite must be an entry the user recorded.
 *   6. `unlisted_mention`, two rules:
 *      - the text names a roster part, person or situation that is not held: as whole words, in
 *        any letter case, and with a plural or possessive `s`/`es` on the name's last word. A
 *        roster item is held when it is in the evidence, or when its name occurs in the text of
 *        an entry the answer cites, so a person that cited entry mentions is not a fabrication.
 *        A `withheld` item (an EXILE part) is never held, even when a cited entry names it, so an
 *        answer that names one is always refused (decision 031);
 *      - the text says "<Name> part(s)" with a capitalised name that no held part carries. This
 *        catches a part the model invents that is not on the roster at all.
 *      Neither rule can catch an invented person, or an invented part written in lower case;
 *      those, and events, are covered only by the cite rules (3 to 5).
 *
 * Text is NFC-normalised before it is split into words, so a name matches in NFC and NFD alike.
 *
 * Pure: no I/O, no clock, no mutation of its inputs.
 */

import type { RecallSelection } from './groundedRecall';

export type RecallRosterItem = {
  readonly id: string;
  readonly kind: 'part' | 'person' | 'situation';
  readonly name: string;
  /** Never held, so an answer may never name it: an EXILE part (decision 031). */
  readonly withheld?: boolean;
};

export type RecallAnswerRejection =
  | 'thin'
  | 'malformed'
  | 'uncited'
  | 'foreign_cite'
  | 'no_entry_cite'
  | 'unlisted_mention';

export type RecallAnswerVerdict =
  | { readonly ok: true; readonly text: string; readonly citeIds: readonly string[] }
  | { readonly ok: false; readonly reason: RecallAnswerRejection };

/**
 * The same word splitting as groundedRecall's `questionTerms`: accented letters and combining
 * marks stay inside their word.
 */
const WORD_SEPARATOR = /[^\p{L}\p{M}\p{N}]+/u;

/** A roster name is matched with or without its leading article ("The Planner", "Planner"). */
const LEADING_ARTICLE = 'the';

/** Endings a name's last word may carry and still be that name ("Planners", "Coaches"). */
const INFLECTIONS: ReadonlySet<string> = new Set(['s', 'es']);

/** A capitalised word directly before "part" or "parts": the shape of a part's name. */
const NAMED_PART = /(\p{Lu}[\p{L}\p{M}]*)\s+parts?(?![\p{L}\p{M}\p{N}])/gu;

/** Capitalised words before "part" that are not a name ("The part of you", "Every part"). */
const NOT_A_NAME: ReadonlySet<string> = new Set([
  'a', 'an', 'another', 'any', 'each', 'every', 'her', 'his', 'its', 'my', 'no', 'one', 'other',
  'our', 'same', 'some', 'that', 'the', 'their', 'these', 'this', 'those', 'which', 'whose',
  'your',
]);

type NamedItem = {
  readonly kind: RecallRosterItem['kind'];
  readonly held: boolean;
  readonly words: readonly string[];
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** Text and cite ids from an untrusted answer, or null when its shape is wrong. */
export function parseRecallAnswer(value: unknown): { text: string; citeIds: string[] } | null {
  if (!isRecord(value)) return null;
  const { text, citeIds } = value;
  if (typeof text !== 'string' || text.trim() === '') return null;
  if (!isStringArray(citeIds)) return null;
  return { text, citeIds: [...citeIds] };
}

function words(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .split(WORD_SEPARATOR)
    .filter((word) => word.length > 0);
}

/** A roster name's words without a leading article; empty when nothing is left. */
function nameWords(name: string): string[] {
  const all = words(name);
  return all[0] === LEADING_ARTICLE ? all.slice(1) : all;
}

/** Whether a text word is `word`, or, when `word` ends a name, `word` with an inflection. */
function wordMatches(textWord: string, word: string, endsName: boolean): boolean {
  if (textWord === word) return true;
  return endsName && textWord.startsWith(word) && INFLECTIONS.has(textWord.slice(word.length));
}

/** Start index of every place `needle` occurs as consecutive whole words in `haystack`. */
function occurrences(haystack: readonly string[], needle: readonly string[]): number[] {
  const starts: number[] = [];
  const last = needle.length - 1;
  for (let start = 0; start + needle.length <= haystack.length; start += 1) {
    const found = needle.every((word, offset) =>
      wordMatches(haystack[start + offset], word, offset === last),
    );
    if (found) starts.push(start);
  }
  return starts;
}

/** Roster items with their name words, and whether the answer may name them. */
function namedRoster(
  roster: readonly RecallRosterItem[],
  evidenceIds: ReadonlySet<string>,
  citedEntryWords: readonly (readonly string[])[],
): NamedItem[] {
  return roster
    .map((item) => {
      const itemWords = nameWords(item.name);
      const inCitedEntry = citedEntryWords.some((text) => occurrences(text, itemWords).length > 0);
      const held = item.withheld !== true && (evidenceIds.has(item.id) || inCitedEntry);
      return { kind: item.kind, held, words: itemWords };
    })
    .filter((item) => item.words.length > 0);
}

/**
 * Whether the text names a roster item that is not held. Words inside a held name are covered
 * first, so "The Inner Planner" (held) is not also read as an unlisted "Planner".
 */
function mentionsUnlistedName(textWords: readonly string[], named: readonly NamedItem[]): boolean {
  const covered = new Set<number>();
  for (const item of named.filter((candidate) => candidate.held)) {
    for (const start of occurrences(textWords, item.words)) {
      item.words.forEach((_word, offset) => covered.add(start + offset));
    }
  }

  return named
    .filter((item) => !item.held)
    .some((item) =>
      occurrences(textWords, item.words).some((start) =>
        item.words.some((_word, offset) => !covered.has(start + offset)),
      ),
    );
}

/** Whether the text says "<Name> part" with a name that no held part carries. */
function mentionsInventedPart(text: string, named: readonly NamedItem[]): boolean {
  const heldParts = named.filter((item) => item.held && item.kind === 'part');
  for (const match of text.normalize('NFC').matchAll(NAMED_PART)) {
    const name = match[1].toLowerCase();
    if (NOT_A_NAME.has(name)) continue;
    const known = heldParts.some((item) =>
      item.words.some((word, offset) => wordMatches(name, word, offset === item.words.length - 1)),
    );
    if (!known) return true;
  }
  return false;
}

/** Each id once, in first-seen order. */
function dedupe(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

/** The words of each cited entry the caller passed text for. */
function citedEntryWords(
  citedEntries: readonly string[],
  entryTexts: Readonly<Record<string, string>>,
): string[][] {
  return citedEntries
    .filter((id) => Object.hasOwn(entryTexts, id) && typeof entryTexts[id] === 'string')
    .map((id) => words(entryTexts[id]));
}

/** The gate, in the order the module comment gives. */
export function gateRecallAnswer(input: {
  readonly selection: RecallSelection;
  readonly answer: unknown;
  readonly roster: readonly RecallRosterItem[];
  /**
   * Each selected entry's text by id, as the caller matched it (RecallCandidate.text). Optional:
   * without it only the evidence makes a roster item held, which refuses more and never less.
   */
  readonly entryTexts?: Readonly<Record<string, string>>;
}): RecallAnswerVerdict {
  const { selection, roster, entryTexts = {} } = input;
  if (selection.verdict === 'thin') return { ok: false, reason: 'thin' };

  const answer = parseRecallAnswer(input.answer);
  if (answer === null) return { ok: false, reason: 'malformed' };

  const citeIds = dedupe(answer.citeIds);
  if (citeIds.length === 0) return { ok: false, reason: 'uncited' };

  const evidenceIds: ReadonlySet<string> = new Set(selection.citeIds);
  if (citeIds.some((id) => !evidenceIds.has(id))) return { ok: false, reason: 'foreign_cite' };

  const entryIds = new Set(
    selection.evidence.filter((item) => item.kind === 'entry').map((item) => item.id),
  );
  const citedEntries = citeIds.filter((id) => entryIds.has(id));
  if (citedEntries.length === 0) return { ok: false, reason: 'no_entry_cite' };

  const named = namedRoster(roster, evidenceIds, citedEntryWords(citedEntries, entryTexts));
  if (mentionsUnlistedName(words(answer.text), named) || mentionsInventedPart(answer.text, named)) {
    return { ok: false, reason: 'unlisted_mention' };
  }

  return { ok: true, text: answer.text, citeIds };
}
