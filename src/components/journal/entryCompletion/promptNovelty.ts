/**
 * Which server prompts are new, judged by what they ask rather than by their row ids (GOO-911,
 * decision 033).
 *
 * suggest-prompts deletes every open enrich and gap_fill prompt and inserts it again after each
 * entry, so ids and created_at change even when the question is the same one. A plain id diff
 * would call every prompt new after every entry. A content key holds whether or not the ids are
 * ever made stable.
 */
import { filterRecordAnswerablePrompts } from '../promptGenerator';

/** The fields of a server prompt (`ServerPrompt`) this module reads. */
export interface NoveltyPrompt {
  id: string;
  type: string;
  /** Null-tolerant: a row the vault returned without a text must not take Home down (goodparts-e6v). */
  text: string | null;
  targetKind: string | null;
  targetId: string | null;
  targetId2: string | null;
}

/** A `disambiguate` prompt: two parts, or two people, that might be one. */
export interface MergeCandidate {
  kind: string | null;
  aId: string | null;
  bId: string | null;
}

export interface PromptNovelty {
  /** New prompts a take can answer, the ones Home lists as cards. */
  answerableCount: number;
  mergeCandidates: MergeCandidate[];
}

export interface NameSource {
  id: string;
  name: string;
}

function normalizedText(text: string | null | undefined): string {
  return (text ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function promptContentKey(p: NoveltyPrompt): string {
  return [p.type, p.targetKind ?? '', p.targetId ?? '', p.targetId2 ?? '', normalizedText(p.text)].join('|');
}

/** The prompts whose content was not in `baselineKeys`, as Home's card counts them. */
export function newPromptsSince(baselineKeys: readonly string[], prompts: readonly NoveltyPrompt[]): PromptNovelty {
  const baseline = new Set(baselineKeys);
  const fresh = prompts.filter((p) => !baseline.has(promptContentKey(p)));
  return {
    answerableCount: filterRecordAnswerablePrompts(fresh).length,
    mergeCandidates: fresh
      .filter((p) => p.type === 'disambiguate')
      .map((p) => ({ kind: p.targetKind, aId: p.targetId, bId: p.targetId2 })),
  };
}

function nameOf(id: string | null, sources: readonly NameSource[]): string | null {
  return sources.find((s) => s.id === id)?.name ?? null;
}

/** "Possible match: Teddy and Theodore", or a nameless line when either name is not known here.
 *  A statement, not a question: the card only opens the entry, and the merge action stays in
 *  MergeCandidateBanner below it. */
export function mergeLine(
  candidate: MergeCandidate,
  names: { parts: readonly NameSource[]; people: readonly NameSource[] },
): string {
  const isPart = candidate.kind === 'part';
  const sources = isPart ? names.parts : names.people;
  const a = nameOf(candidate.aId, sources);
  const b = nameOf(candidate.bId, sources);
  if (a && b) return `Possible match: ${a} and ${b}`;
  return isPart ? 'Two parts might be the same' : 'Two people might be the same';
}

/** Every prompt on screen at the first view counts as seen, so a launch marks nothing new. */
export function initialSeenKeys(prompts: readonly NoveltyPrompt[]): ReadonlySet<string> {
  return new Set(prompts.map(promptContentKey));
}

/** The seen set with these prompts added. A new set; the old one is left as it was. */
export function markSeen(seen: ReadonlySet<string>, prompts: readonly NoveltyPrompt[]): ReadonlySet<string> {
  return new Set([...seen, ...prompts.map(promptContentKey)]);
}

/** Server ids of the prompts to mark "New". Nothing before the seen set is seeded. */
export function newChipIds(seen: ReadonlySet<string> | null, prompts: readonly NoveltyPrompt[]): ReadonlySet<string> {
  if (seen === null) return new Set();
  return new Set(prompts.filter((p) => !seen.has(promptContentKey(p))).map((p) => p.id));
}
