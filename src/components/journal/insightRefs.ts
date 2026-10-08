/** GOO-455: insight text arrives with entry citations as id-carrying tokens —
 *  "[entry:<uuid>]" — written by the worker at generation time (only the
 *  synthesize stage can resolve the model's "(entry 3)" prompt ordinals).
 *  This module splits text into renderable segments; legacy insights with raw
 *  "(entry N)" prose, and date-only "(2026-10-08)" citations, fall through as
 *  plain text, harmlessly.
 *
 *  GOO-1010: the worker used to consume the parentheses with the ordinal, so a
 *  bare title landed mid-sentence. Citations are now grouped here and rendered
 *  as a parenthetical — "(Title)", or "(Title A; Title B)" for adjacent tokens —
 *  by the detail screen and by plainEntryRefs alike. Parentheses that already
 *  wrap the group (the worker's output since GOO-1010) are consumed and re-added
 *  once, and a group inside a wider parenthetical ("(see [entry:…])") is not
 *  wrapped a second time.
 *
 *  A bare token is either a legacy parenthetical (stored rows, where "(entry N)"
 *  lost its parentheses) or a prose citation, "In entry 2, you…", which the
 *  worker leaves bare on purpose because it is a noun in the sentence. The text
 *  cannot say which, so the words before the token decide: after a preposition
 *  or at the start of a sentence it is a noun and stays bare; anywhere else it
 *  sat where "(entry N)" used to and is wrapped. "and"/"or" between two bare
 *  groups carries the first group's form on to the second. */

export type InsightTextSegment =
  | { kind: 'text'; text: string }
  /** `wrap`: the renderer adds the surrounding parentheses. */
  | { kind: 'refs'; ids: string[]; wrap: boolean };

/** Between two titles in one citation group. */
export const CITATION_SEPARATOR = '; ';

const TOKEN_SOURCE = String.raw`\[entry:[0-9a-fA-F-]{36}\]`;
const TOKEN_ID = /\[entry:([0-9a-fA-F-]{36})\]/g;
/** An optional opening parenthesis, a run of tokens separated only by
 *  whitespace, commas or semicolons, and an optional closing parenthesis. */
const GROUP = new RegExp(
  String.raw`(\(\s*)?(${TOKEN_SOURCE}(?:[\s,;]*${TOKEN_SOURCE})*)(\s*\))?`,
  'g',
);

/** Unclosed "(" count in `text`; a stray ")" never goes below zero. */
function openParenDepth(text: string): number {
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
  }
  return depth;
}

/** Text before a token that makes it a noun: the start of the text or of a
 *  sentence, or a preposition the model writes before "entry N". */
const NOUN_LEAD = new RegExp(
  String.raw`(?:^|[.!?]\s+|\n\s*|\b(?:in|on|from|of|like|as|with|about|during|since|after|before|between|than|unlike|to|by|for|at|into|across|through|via|both|see)\s+)$`,
  'i',
);
/** Only a conjunction between two citation groups: "A and B", "A, or B". */
const CONJUNCTION_ONLY = /^[\s,]*\b(?:and|or)\s+$/i;

/** Whether a bare group at depth 0 is a parenthetical (wrap) or a noun (bare).
 *  `previous` is the form of the bare group just before it, if there is one;
 *  `between` is the text since that group. */
function wrapsBareGroup(before: string, between: string, previous: boolean | null): boolean {
  if (previous !== null && CONJUNCTION_ONLY.test(between)) return previous;
  return !NOUN_LEAD.test(before);
}

/** Ids in citation order; an entry cited twice in one group is listed once. */
function tokenIds(run: string): string[] {
  return [...new Set(Array.from(run.matchAll(TOKEN_ID), (m) => m[1]))];
}

export function splitCitations(text: string): InsightTextSegment[] {
  const segments: InsightTextSegment[] = [];
  let last = 0;
  /** The previous group's form when it was a bare group at depth 0, else null. */
  let previousBare: boolean | null = null;
  for (const m of text.matchAll(GROUP)) {
    const [whole, open, run, close] = m;
    const wrapped = open !== undefined && close !== undefined;
    // A lone "(" or ")" is not the group's own wrapper: it stays in the prose.
    const start = wrapped || open === undefined ? m.index : m.index + open.length;
    const end = wrapped || close === undefined ? m.index + whole.length : m.index + whole.length - close.length;
    if (start > last) segments.push({ kind: 'text', text: text.slice(last, start) });
    const before = text.slice(0, start);
    const bare = !wrapped && openParenDepth(before) === 0;
    const wrap: boolean = wrapped || (bare && wrapsBareGroup(before, text.slice(last, start), previousBare));
    previousBare = bare ? wrap : null;
    segments.push({ kind: 'refs', ids: tokenIds(run), wrap });
    last = end;
  }
  if (last < text.length) segments.push({ kind: 'text', text: text.slice(last) });
  return segments.length > 0 ? segments : [{ kind: 'text', text: '' }];
}

/** Inline links live inside a sentence — half the evidence row's 80-char cap,
 *  or a long title becomes a paragraph-wide underline. */
const MAX_INLINE_LABEL = 48;

type EvidenceLike = ReadonlyArray<{ id: string; title?: string; createdAt?: Date }>;

/** The tappable label for a cited entry: its title, else its date, else a
 *  neutral phrase — never the raw id, never "entry 3". */
export function entryRefLabel(id: string, evidence: EvidenceLike): string {
  const match = evidence.find((e) => e.id === id);
  const title = match?.title?.trim();
  if (title) {
    return title.length > MAX_INLINE_LABEL ? `${title.slice(0, MAX_INLINE_LABEL)}...` : title;
  }
  if (match?.createdAt instanceof Date) {
    return match.createdAt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return 'an earlier entry';
}

/** Card-safe flattening: each citation group becomes its labels as plain
 *  prose, "(Title A; Title B)" — cards and share sheets carry no nested links. */
export function plainEntryRefs(text: string, evidence: EvidenceLike): string {
  return splitCitations(text)
    .map((s) => {
      if (s.kind === 'text') return s.text;
      const labels = s.ids.map((id) => entryRefLabel(id, evidence)).join(CITATION_SEPARATOR);
      return s.wrap ? `(${labels})` : labels;
    })
    .join('');
}
