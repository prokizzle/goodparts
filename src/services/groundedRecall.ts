/**
 * Grounded recall: which of the user's own records may back an answer, and whether there are
 * enough of them to answer at all (GOO-783, under GOO-650).
 *
 * "Ask your journal" is only trustworthy if every claim in the answer points at something the
 * user actually recorded. The model that writes the answer may live in the worker, but the two
 * decisions that make it grounded are made here, where they are deterministic and testable:
 *
 *   1. Evidence selection. Candidates (entries, parts, people, situations) are scored against
 *      the question's content words and ordered by score, then by id. Cite ids are copied from
 *      the candidates that survive; nothing here ever builds an id, so a cite always names a
 *      record the caller passed in.
 *   2. Gates. An empty question is an error; a second ask inside the cooldown is refused; and
 *      when too few completed entries match, the verdict is `thin` with no evidence and no
 *      cites, so the caller refuses rather than letting a model improvise.
 *
 * Only completed entries count. An entry is complete when its effective status (the live
 * pipeline status when the caller has one, else the stored one) is `enriched`, the one status
 * `pipelineUtils.STATUS_TO_STATE` maps to `done`; a take still recording, transcribing, moving
 * through the pipeline or being re-processed carries some other status and is ignored. Parts,
 * people and situations are pipeline output, so they have no take status, but they cannot carry
 * an answer on their own: the verdict counts matched entries only, and the evidence cap always
 * keeps the entries that earned the verdict.
 *
 * A candidate is evidence only when it contains at least RECALL_MIN_TERM_COVERAGE of the
 * question's content words: one word of a two-word question is enough, one word of a
 * three-word question is not. The framing words of a recall question ("feel", "remember",
 * "this week") are not content words at all, so entries cannot pass the density gate by
 * sharing only the way the question was asked.
 *
 * Candidates usually come from database rows, so the input is checked at runtime: a malformed
 * candidate or one of an unknown kind is dropped and never cited.
 *
 * Pure: no I/O, no clock (the caller injects `now`), no mutation of its inputs.
 */

import { STATUS_TO_STATE } from '../data/pipelineUtils';

/** Matched completed entries needed before the verdict is `enough`. */
export const RECALL_MIN_ENTRY_EVIDENCE = 2;

/** Most evidence items returned (and so cited) for one question. */
export const RECALL_MAX_EVIDENCE = 8;

/** Minimum time between two asks, in milliseconds. */
export const RECALL_COOLDOWN_MS = 30_000;

/** Question words shorter than this are ignored as terms. */
export const RECALL_MIN_TERM_LENGTH = 3;

/** Share of the question's terms a candidate must contain to count as evidence (at least one). */
export const RECALL_MIN_TERM_COVERAGE = 0.5;

/** Every candidate kind recall accepts; anything else is dropped at the boundary. */
export const RECALL_CANDIDATE_KINDS = ['entry', 'part', 'person', 'situation'] as const;

/**
 * Framing words a recall question is made of ("what did I say about ...") that would otherwise
 * match nearly every entry. Words shorter than RECALL_MIN_TERM_LENGTH are dropped anyway.
 */
const STOPWORDS: ReadonlySet<string> = new Set([
  'about', 'after', 'all', 'and', 'any', 'are', 'been', 'before', 'but', 'can', 'could', 'did',
  'does', 'doing', 'done', 'ever', 'for', 'from', 'had', 'has', 'have', 'how', 'into', 'just',
  'know', 'last', 'like', 'mine', 'more', 'most', 'myself', 'not', 'now', 'often', 'our', 'out',
  'over', 'said', 'say', 'says', 'should', 'some', 'tell', 'than', 'that', 'the', 'their',
  'them', 'then', 'there', 'these', 'they', 'this', 'those', 'time', 'told', 'usually', 'very',
  'was', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why', 'will', 'with',
  'would', 'you', 'your',
  // Framing verbs and time words of a recall question: "how did I feel", "what did I mention
  // this week". They say how to look, not what to look for.
  'feel', 'feeling', 'feelings', 'feels', 'felt', 'mention', 'mentioned', 'really', 'remember',
  'talk', 'talked', 'talking', 'think', 'thinking', 'thought', 'thoughts', 'today', 'week',
  'weeks', 'year', 'years',
]);

/**
 * Anything that is not a letter, combining mark or digit separates words, so accented letters
 * stay intact in NFC and NFD alike (recallAnswerGate.ts splits the same way).
 */
const WORD_SEPARATOR = /[^\p{L}\p{M}\p{N}]+/u;

export type RecallEntryCandidate = {
  readonly kind: 'entry';
  readonly id: string;
  /** The text to match against: transcript, title, summary, joined by the caller. */
  readonly text: string;
  /** The entry's stored backend status, as `JournalEntry.status` carries it. */
  readonly status: string;
  /**
   * The live pipeline status (`pipelineStatuses[id].status`) when one is known. The stored row
   * lags a running pipeline, e.g. after a retry or re-analysis, so this wins when present, as in
   * `firstCompletionHandoff`.
   */
  readonly liveStatus?: string;
};

export type RecallDerivedCandidate = {
  readonly kind: 'part' | 'person' | 'situation';
  readonly id: string;
  /** The text to match against: name, summary, description. */
  readonly text: string;
};

export type RecallCandidate = RecallEntryCandidate | RecallDerivedCandidate;

export type RecallCandidateKind = RecallCandidate['kind'];

export type RecallEvidence = {
  readonly id: string;
  readonly kind: RecallCandidateKind;
  /** Distinct question terms found in the candidate's text. */
  readonly score: number;
};

export type RecallDensityVerdict = 'enough' | 'thin';

export type RecallSelection =
  | {
      readonly ok: true;
      readonly verdict: 'enough';
      readonly evidence: readonly RecallEvidence[];
      /** The evidence ids in evidence order; never empty. */
      readonly citeIds: readonly string[];
    }
  | {
      readonly ok: true;
      readonly verdict: 'thin';
      readonly evidence: readonly [];
      readonly citeIds: readonly [];
    };

export type RecallCooldownCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly error: 'cooldown'; readonly retryAfterMs: number }
  | { readonly ok: false; readonly error: 'invalid_clock' };

/** A missing, non-string, empty or whitespace question. */
export type RecallQuestionError = { readonly ok: false; readonly error: 'empty_question' };

export type GroundedRecallResult =
  | RecallSelection
  | RecallQuestionError
  | Exclude<RecallCooldownCheck, { ok: true }>;

const THIN: RecallSelection = Object.freeze({
  ok: true,
  verdict: 'thin',
  evidence: Object.freeze([]) as readonly [],
  citeIds: Object.freeze([]) as readonly [],
});

const EMPTY_QUESTION: RecallQuestionError = Object.freeze({ ok: false, error: 'empty_question' });

const KINDS: ReadonlySet<string> = new Set(RECALL_CANDIDATE_KINDS);

function words(text: string): string[] {
  return text.normalize('NFC').toLowerCase().split(WORD_SEPARATOR);
}

/** The question's distinct content words, in first-seen order. */
export function questionTerms(question: string): readonly string[] {
  const kept = words(question).filter(
    (word) => word.length >= RECALL_MIN_TERM_LENGTH && !STOPWORDS.has(word),
  );
  return [...new Set(kept)];
}

/** How many distinct terms appear as whole words in the candidate's text. */
export function scoreCandidate(terms: readonly string[], candidate: RecallCandidate): number {
  const present = new Set(words(candidate.text));
  return terms.filter((term) => present.has(term)).length;
}

/** True only for an entry whose pipeline finished; never for a live, partial or re-run take. */
export function isCompletedEntryCandidate(candidate: RecallCandidate): boolean {
  if (candidate.kind !== 'entry') return false;
  return STATUS_TO_STATE[candidate.liveStatus ?? candidate.status] === 'done';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null;
}

/** Runtime shape check for a candidate that may come from an untyped database row. */
export function isRecallCandidate(value: unknown): value is RecallCandidate {
  if (!isRecord(value)) return false;
  const { kind, id, text } = value;
  if (typeof kind !== 'string' || !KINDS.has(kind)) return false;
  if (typeof id !== 'string' || typeof text !== 'string') return false;
  if (kind !== 'entry') return true;
  const { status, liveStatus } = value;
  return typeof status === 'string' && (liveStatus === undefined || typeof liveStatus === 'string');
}

/** The question's text when it has any, else null. */
function usableQuestion(question: unknown): string | null {
  if (typeof question !== 'string' || question.trim() === '') return null;
  return question;
}

/** Fewest distinct terms a candidate must contain to count as evidence. */
export function minimumTermMatches(termCount: number): number {
  return Math.max(1, Math.ceil(termCount * RECALL_MIN_TERM_COVERAGE));
}

/**
 * First occurrence of each id wins. A later row with the same id is ignored even when it looks
 * more complete: two rows disagreeing about one entry is ambiguous, and recall prefers to leave
 * that entry out over guessing which row is true.
 */
function dedupeById(candidates: readonly RecallCandidate[]): readonly RecallCandidate[] {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    if (seen.has(candidate.id)) return false;
    seen.add(candidate.id);
    return true;
  });
}

function isAdmissible(candidate: RecallCandidate): boolean {
  if (candidate.id.trim() === '') return false;
  return candidate.kind !== 'entry' || isCompletedEntryCandidate(candidate);
}

/**
 * The top RECALL_MAX_EVIDENCE items, always keeping the best RECALL_MIN_ENTRY_EVIDENCE entries
 * so derived records that outscore them cannot push out the evidence the verdict rests on.
 * `matched` is already in evidence order; the result is too.
 */
function capEvidence(
  matched: readonly RecallEvidence[],
  entries: readonly RecallEvidence[],
): readonly RecallEvidence[] {
  const reserved = new Set(entries.slice(0, RECALL_MIN_ENTRY_EVIDENCE));
  const others = matched
    .filter((item) => !reserved.has(item))
    .slice(0, RECALL_MAX_EVIDENCE - reserved.size);
  return [...reserved, ...others].sort(compareEvidence);
}

/** Score descending, then id ascending by code unit, so the order never depends on locale. */
function compareEvidence(a: RecallEvidence, b: RecallEvidence): number {
  if (a.score !== b.score) return b.score - a.score;
  return a.id < b.id ? -1 : 1;
}

/** Validate the question, then pick and order the evidence and decide the density verdict. */
export function selectRecallEvidence(input: {
  readonly question: string;
  readonly candidates: readonly RecallCandidate[];
}): RecallSelection | RecallQuestionError {
  const question = usableQuestion(input.question);
  if (question === null) return EMPTY_QUESTION;

  const terms = questionTerms(question);
  const needed = minimumTermMatches(terms.length);
  const candidates: readonly unknown[] = Array.isArray(input.candidates) ? input.candidates : [];
  const matched = dedupeById(candidates.filter(isRecallCandidate))
    .filter(isAdmissible)
    .map((candidate): RecallEvidence => ({
      id: candidate.id,
      kind: candidate.kind,
      score: scoreCandidate(terms, candidate),
    }))
    .filter((evidence) => evidence.score >= needed)
    .sort(compareEvidence);

  const entries = matched.filter((evidence) => evidence.kind === 'entry');
  if (entries.length < RECALL_MIN_ENTRY_EVIDENCE) return THIN;

  const evidence = capEvidence(matched, entries);
  return {
    ok: true,
    verdict: 'enough',
    evidence,
    citeIds: evidence.map((item) => item.id),
  };
}

/**
 * Whether another ask is allowed now. `lastAskedAt` is null before the first ask.
 *
 * A clock that reads earlier than the last ask (a device time change) allows the ask rather than
 * locking the user out for however far the clock jumped.
 */
export function checkRecallCooldown(input: {
  readonly now: number;
  readonly lastAskedAt: number | null;
}): RecallCooldownCheck {
  const { now, lastAskedAt } = input;
  if (!Number.isFinite(now)) return { ok: false, error: 'invalid_clock' };
  if (lastAskedAt === null) return { ok: true };
  if (!Number.isFinite(lastAskedAt)) return { ok: false, error: 'invalid_clock' };

  const elapsed = now - lastAskedAt;
  if (elapsed >= 0 && elapsed < RECALL_COOLDOWN_MS) {
    return { ok: false, error: 'cooldown', retryAfterMs: RECALL_COOLDOWN_MS - elapsed };
  }
  return { ok: true };
}

/** All gates in order: question, cooldown, then evidence density. */
export function groundRecall(input: {
  readonly question: string;
  readonly candidates: readonly RecallCandidate[];
  readonly now: number;
  readonly lastAskedAt: number | null;
}): GroundedRecallResult {
  if (usableQuestion(input.question) === null) return EMPTY_QUESTION;
  const cooldown = checkRecallCooldown(input);
  if (!cooldown.ok) return cooldown;
  return selectRecallEvidence(input);
}
