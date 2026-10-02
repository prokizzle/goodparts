/**
 * The words on Home's "what this entry found" card, and what VoiceOver says about it (GOO-911,
 * decision 033).
 *
 * Phase 1 is what the entry found by 'enriched': its parts and people, and which of them are new.
 * Phase 2 is what arrives later in the watch window: an insight citing it, new prompts, its
 * reflection, possible matches. Announcements carry counts only, never a name or entry text.
 */
import type { EntryFinding, EntryFindings } from '../../../supabase/entryFindingsMapper';
import type { NameSource } from './promptNovelty';

export const SEPARATOR = ' · ';
const MAX_MERGE_LINES = 2;
export const LOAD_FAILED_LINE = 'Couldn’t load what it found';
export const PENDING_LINE = 'Still looking for more…';

export type FindingsLoadState = 'loading' | 'ready' | 'failed';

export interface FindingCount {
  total: number;
  fresh: number;
}

/** What arrived after phase 1. Derived each render; nothing here is stored. */
export interface Phase2Items {
  insightCount: number;
  promptCount: number;
  reflectionReady: boolean;
  mergeLines: string[];
}

export type Phase2Key = 'insight' | 'prompts' | 'reflection' | 'merge';

export interface CompletionSummary {
  title: string;
  lines: string[];
  /** Muted, while the watch window is open: more may still arrive. Null once it closes. */
  pendingLine: string | null;
  accessibilityLabel: string;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * A part or person this entry created carries the entry's effective date as its first_seen
 * (GOO-620), so "first seen at or after the entry" is "new". Unknown dates count as updated:
 * claiming something is new without knowing is the worse error.
 */
export function isNewFinding(f: EntryFinding, effectiveAtMs: number | null): boolean {
  return f.firstSeenMs !== null && effectiveAtMs !== null && f.firstSeenMs >= effectiveAtMs;
}

function count(items: readonly EntryFinding[], effectiveAtMs: number | null): FindingCount {
  return { total: items.length, fresh: items.filter((f) => isNewFinding(f, effectiveAtMs)).length };
}

export function classifyFindings(f: EntryFindings): { parts: FindingCount; people: FindingCount } {
  // A backdated entry stamps its own past date on what it created, so nothing it found can be
  // told apart as new: counts only.
  const at = f.fromTake ? f.effectiveAtMs : null;
  return { parts: count(f.parts, at), people: count(f.people, at) };
}

function countPhrase(c: FindingCount, one: string, many: string): string | null {
  if (c.total === 0) return null;
  if (c.fresh === c.total) return plural(c.total, `new ${one}`, `new ${many}`);
  const base = plural(c.total, one, many);
  return c.fresh === 0 ? base : `${base} (${c.fresh} new)`;
}

/** "1 person · 2 parts (1 new)". Null until the findings have arrived. */
export function phase1Line(f: EntryFindings | null): string | null {
  if (f === null) return null;
  const { parts, people } = classifyFindings(f);
  const phrases = [countPhrase(people, 'person', 'people'), countPhrase(parts, 'part', 'parts')]
    .filter((p): p is string => p !== null);
  return phrases.length ? phrases.join(SEPARATOR) : 'No parts or people this time';
}

/**
 * The part or person the entry was about. The store's rows come first; the findings carry the
 * name of one outside the store's top 20. An entry or insight subject has no name to show.
 */
export function resolveSubjectName(
  subject: { kind: string; id: string } | null,
  sources: { parts: readonly NameSource[]; mentions: readonly NameSource[] },
  findings: EntryFindings | null,
): string | null {
  if (subject === null) return null;
  const pools: Record<string, ReadonlyArray<readonly NameSource[]>> = {
    part: [sources.parts, findings?.parts ?? []],
    mention: [sources.mentions, findings?.people ?? []],
  };
  const pool = pools[subject.kind] ?? [];
  for (const rows of pool) {
    const match = rows.find((r) => r.id === subject.id);
    if (match) return match.name;
  }
  return null;
}

export function phase2Lines(items: Phase2Items): string[] {
  const lines: string[] = [];
  if (items.insightCount > 0) lines.push(items.insightCount === 1 ? 'New insight' : `${items.insightCount} new insights`);
  if (items.promptCount > 0) lines.push(`${plural(items.promptCount, 'new prompt', 'new prompts')} below`);
  if (items.reflectionReady) lines.push('Reflection ready');
  lines.push(...items.mergeLines.slice(0, MAX_MERGE_LINES));
  const more = items.mergeLines.length - MAX_MERGE_LINES;
  if (more > 0) lines.push(`+${plural(more, 'more possible match', 'more possible matches')}`);
  return lines;
}

export interface SummaryInput {
  subjectName: string | null;
  findings: EntryFindings | null;
  loadState: FindingsLoadState;
  phase2: Phase2Items;
  /** The watch window is still open. */
  watching: boolean;
}

export function buildSummary({ subjectName, findings, loadState, phase2, watching }: SummaryInput): CompletionSummary {
  const title = subjectName ? `Your entry about ${subjectName} is ready` : 'Your entry is ready';
  const first = loadState === 'failed' ? LOAD_FAILED_LINE : phase1Line(findings);
  const lines = [...(first === null ? [] : [first]), ...phase2Lines(phase2)];
  const pendingLine = watching && loadState !== 'failed' ? PENDING_LINE : null;
  // VoiceOver hears that more may come too, without the ellipsis read aloud.
  const spoken = [...lines, ...(pendingLine === null ? [] : [pendingLine.replace(/…$/, '')])]
    .map((line) => line.split(SEPARATOR).join(', '));
  return { title, lines, pendingLine, accessibilityLabel: [title, ...spoken].join('. ') };
}

/**
 * "Entry ready. 1 person, 2 parts noticed." Counts only: no name, no entry text. Late items
 * already present at the first read (`items`) are said here too, not as a later update.
 */
export function phase1Announcement(f: EntryFindings | null, items: Phase2Items | null = null): string {
  const late = items === null ? [] : phase2Phrases(items, phase1LateKeys(items));
  const tail = late.length ? ` ${late.join(', ')}.` : '';
  return `${phase1Base(f)}${tail.replace(/^ ./, (c) => c.toUpperCase())}`;
}

function phase1Base(f: EntryFindings | null): string {
  if (f === null) return 'Entry ready.';
  const { parts, people } = classifyFindings(f);
  const phrases = [
    people.total ? plural(people.total, 'person', 'people') : null,
    parts.total ? plural(parts.total, 'part', 'parts') : null,
  ].filter((p): p is string => p !== null);
  return phrases.length ? `Entry ready. ${phrases.join(', ')} noticed.` : 'Entry ready. No parts or people this time.';
}

const PHASE2_ORDER: readonly Phase2Key[] = ['insight', 'prompts', 'reflection', 'merge'];

/** The late items phase 1 says, and so counts as spoken: every one present, or none without items. */
export function phase1LateKeys(items: Phase2Items | null): Phase2Key[] {
  return items === null ? [] : phase2Keys(items);
}

/** Which phase-2 items are present, in the order they are spoken. */
export function phase2Keys(items: Phase2Items): Phase2Key[] {
  const present: Record<Phase2Key, boolean> = {
    insight: items.insightCount > 0,
    prompts: items.promptCount > 0,
    reflection: items.reflectionReady,
    merge: items.mergeLines.length > 0,
  };
  return PHASE2_ORDER.filter((key) => present[key]);
}

function phase2Phrases(items: Phase2Items, keys: readonly Phase2Key[]): string[] {
  const phrase: Record<Phase2Key, () => string> = {
    insight: () => (items.insightCount === 1 ? 'a new insight' : `${items.insightCount} new insights`),
    prompts: () => plural(items.promptCount, 'new prompt', 'new prompts'),
    reflection: () => 'reflection ready',
    merge: () => (items.mergeLines.length === 1 ? 'a possible match' : `${items.mergeLines.length} possible matches`),
  };
  return PHASE2_ORDER.filter((key) => keys.includes(key)).map((key) => phrase[key]());
}

/** "Entry update: a new insight, 3 new prompts." for the keys not yet spoken. Counts only. */
export function phase2Announcement(items: Phase2Items, keys: readonly Phase2Key[]): string {
  return `Entry update: ${phase2Phrases(items, keys).join(', ')}.`;
}
