// PARKED (2026-09-25, GOO-762): the Session Prep Packet will not be built as specced. See decision
// 021 for why and for what would reopen it. Nothing outside this module's test imports it. It stays
// until the owner decides whether to remove it; do not wire it into a screen without reopening 021.
import { partStanceLabel } from '../components/partStanceLabel';

export interface SessionPrepWindow { start: string; end: string }
interface ScopedRead { window: SessionPrepWindow; complete: boolean }
interface Rows<T> extends ScopedRead { rows: T[] }
/** Already owner-scoped aggregates, never a cached/top-N journal page. Dates are UTC YYYY-MM-DD. */
export interface SessionPrepInput {
  window: SessionPrepWindow;
  entries: ScopedRead & { count: number | null };
  parts: Rows<{ name: string; stances: { date: string; stance: string | null }[] }>;
  // Same first/second shape as the MCP partCooccurrences aggregate, without entry references.
  cooccurrences: Rows<{ first: { name: string }; second: { name: string }; count: number }>;
  prompts: Rows<{ text: string }>;
}
/** Explicit projection: no raw entry, quote, audio or conversation fields, nor an index signature. */
export interface SessionPrepPacket {
  readonly window: Readonly<SessionPrepWindow>;
  readonly parts: readonly { readonly name: string; readonly stanceLabels: readonly string[] }[];
  readonly cooccurrences: readonly { readonly first: string; readonly second: string }[];
  readonly prompts: readonly string[];
  readonly provenance: string;
}

function validDate(date: string): boolean {
  const time = Date.parse(date);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === date;
}
function text(value: string): string {
  const cleaned = value.trim();
  if (!cleaned) throw new Error('Missing summary text');
  return cleaned;
}

export function generateSessionPrep(input: SessionPrepInput): SessionPrepPacket {
  const { start, end } = input.window;
  if (!validDate(start) || !validDate(end) || start > end) throw new Error('Invalid date window');
  for (const read of [input.entries, input.parts, input.cooccurrences, input.prompts]) {
    if (!read.complete) throw new Error('Incomplete Session Prep read');
    if (read.window.start !== start || read.window.end !== end) throw new Error('Mismatched read window');
  }
  const count = input.entries.count;
  if (count === null || !Number.isSafeInteger(count) || count < 0) throw new Error('Unverified entry count');
  if (count === 0 && (input.parts.rows.length > 0 || input.cooccurrences.rows.length > 0)) {
    throw new Error('Summary contradicts empty entry window');
  }
  const parts = input.parts.rows.map(part => {
    for (const observation of part.stances) {
      if (!validDate(observation.date) || observation.date < start || observation.date > end) {
        throw new Error('Stance outside date window');
      }
    }
    const labels = [...part.stances].sort((a, b) => a.date.localeCompare(b.date))
      .map(observation => partStanceLabel(observation.stance)).filter((label): label is string => label !== null);
    return { name: text(part.name), stanceLabels: labels.filter((label, i) => label !== labels[i - 1]) };
  });
  const cooccurrences = input.cooccurrences.rows.map(pair => {
    if (!Number.isSafeInteger(pair.count) || pair.count < 1 || pair.count > count) {
      throw new Error('Invalid co-occurrence count');
    }
    return { first: text(pair.first.name), second: text(pair.second.name) };
  });
  return {
    window: { start, end }, parts, cooccurrences,
    prompts: input.prompts.rows.map(prompt => text(prompt.text)),
    provenance: `Generated from ${count} ${count === 1 ? 'entry' : 'entries'}. No transcripts, audio or conversation text included.`,
  };
}

/** Plain text inside Markdown; no caller-supplied links, HTML or headings. */
function markdownText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\s+/g, ' ').replace(/[\\`*_{}\[\]()#+.!|~-]/g, '\\$&');
}
export function sessionPrepMarkdown(packet: SessionPrepPacket): string {
  const section = (title: string, rows: string[], empty: string) =>
    `## ${title}\n\n${rows.length ? rows.map(row => `- ${row}`).join('\n') : empty}`;
  return [
    '# Session Prep',
    `${markdownText(packet.window.start)} to ${markdownText(packet.window.end)} (UTC)`,
    section('Active parts', packet.parts.map(part => markdownText(part.name)
      + (part.stanceLabels.length ? ` — recorded stances: ${part.stanceLabels.map(markdownText).join(' then ')}` : '')),
    'No parts recorded in this window.'),
    section('Appeared together', packet.cooccurrences.map(pair => `${markdownText(pair.first)} + ${markdownText(pair.second)}`),
      'No co-occurrences recorded in this window.'),
    section('Open curiosity prompts', packet.prompts.map(markdownText), 'No open prompts in this window.'),
    markdownText(packet.provenance),
  ].join('\n\n');
}
