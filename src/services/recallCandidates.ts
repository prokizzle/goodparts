/**
 * The store's records as grounded recall's inputs (GOO-788): candidates for evidence selection
 * (groundedRecall.ts), the roster the answer gate checks names against (recallAnswerGate.ts), and
 * each selected entry's text.
 *
 * Two rules the recall-answer function mirrors, so the two sides select and verify the same way:
 *   - An EXILE part is never a candidate, whatever its depth consent (decision 031). It stays on
 *     the ROSTER marked `withheld`, so an answer that names it is refused as an unlisted mention
 *     even when a cited entry's own text names it. The server refuses such an answer too.
 *   - A mention's recall kind is `situation` for a situation and `person` for everything else
 *     (person, pet, place): the contract's `mentionKindMap`, which recallCandidates.test.ts holds
 *     equal to recall-contract.json.
 *
 * Pure: no I/O, no clock, no mutation of its inputs.
 */

import type { RecallCandidate } from './groundedRecall';
import type { RecallRosterItem } from './recallAnswerGate';

/** The fields of a journal entry recall reads. */
export interface RecallEntrySource {
  readonly id: string;
  readonly transcript?: string;
  readonly status: string;
  readonly title?: string;
  readonly analysis?: { readonly summary?: string };
}

/** The fields of a part recall reads. */
export interface RecallPartSource {
  readonly id: string;
  readonly name: string;
  readonly roleCategory: string;
  readonly description?: string;
  readonly summary?: string;
}

/** The fields of a mention (a person, pet, place or situation) recall reads. */
export interface RecallMentionSource {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly summary?: string;
}

export type RecallMentionKind = 'person' | 'situation';

const EXILE = 'EXILE';

/** A mention's recall kind: situation stays situation, every other kind is a person. */
export function recallMentionKind(type: string): RecallMentionKind {
  return type === 'situation' ? 'situation' : 'person';
}

/** Whether a part is an exile, which recall withholds. */
export function isExilePart(part: Pick<RecallPartSource, 'roleCategory'>): boolean {
  return part.roleCategory.toUpperCase() === EXILE;
}

function joined(...parts: (string | undefined)[]): string {
  return parts
    .map((part) => part?.trim() ?? '')
    .filter((part) => part !== '')
    .join('\n');
}

/** The text an entry is matched on: its title, summary and transcript. */
export function recallEntryText(entry: RecallEntrySource): string {
  return joined(entry.title, entry.analysis?.summary, entry.transcript);
}

export function buildRecallCandidates(input: {
  readonly entries: readonly RecallEntrySource[];
  readonly pipelineStatuses: Readonly<Record<string, { readonly status: string } | undefined>>;
  readonly parts: readonly RecallPartSource[];
  readonly mentions: readonly RecallMentionSource[];
}): RecallCandidate[] {
  const entries = input.entries.map((entry): RecallCandidate => {
    const live = Object.hasOwn(input.pipelineStatuses, entry.id) ? input.pipelineStatuses[entry.id] : undefined;
    return {
      kind: 'entry',
      id: entry.id,
      text: recallEntryText(entry),
      status: entry.status,
      ...(live ? { liveStatus: live.status } : {}),
    };
  });
  const parts = input.parts
    .filter((part) => !isExilePart(part))
    .map((part): RecallCandidate => ({
      kind: 'part',
      id: part.id,
      text: joined(part.name, part.description, part.summary),
    }));
  const mentions = input.mentions.map((mention): RecallCandidate => ({
    kind: recallMentionKind(mention.type),
    id: mention.id,
    text: joined(mention.name, mention.summary),
  }));
  return [...entries, ...parts, ...mentions];
}

/**
 * Every part and mention, by name, for the answer gate's unlisted-name check. Exiles are on it,
 * marked `withheld`, so no answer may name one.
 */
export function buildRecallRoster(
  parts: readonly RecallPartSource[],
  mentions: readonly RecallMentionSource[],
): RecallRosterItem[] {
  return [
    ...parts.map((part): RecallRosterItem => ({
      id: part.id,
      kind: 'part',
      name: part.name,
      ...(isExilePart(part) ? { withheld: true } : {}),
    })),
    ...mentions.map((mention): RecallRosterItem => ({
      id: mention.id,
      kind: recallMentionKind(mention.type),
      name: mention.name,
    })),
  ];
}

/** Each selected entry's matched text, by id. */
export function buildEntryTexts(
  selection: { readonly evidence: readonly { readonly id: string; readonly kind: string }[] },
  entries: readonly RecallEntrySource[],
): Record<string, string> {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const texts: Record<string, string> = {};
  for (const item of selection.evidence) {
    const entry = item.kind === 'entry' ? byId.get(item.id) : undefined;
    if (entry) texts[item.id] = recallEntryText(entry);
  }
  return texts;
}
