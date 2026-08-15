/** GOO-455: insight text arrives with entry citations as id-carrying tokens —
 *  "[entry:<uuid>]" — written by the worker at generation time (only the
 *  synthesize stage can resolve the model's "(entry 3)" prompt ordinals).
 *  This module splits text into renderable segments; legacy insights with raw
 *  "(entry N)" prose fall through as plain text, harmlessly. */

export type InsightTextSegment =
  | { kind: 'text'; text: string }
  | { kind: 'entry'; id: string };

const TOKEN = /\[entry:([0-9a-fA-F-]{36})\]/g;

export function splitEntryRefs(text: string): InsightTextSegment[] {
  const segments: InsightTextSegment[] = [];
  let last = 0;
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m !== null; m = TOKEN.exec(text)) {
    if (m.index > last) segments.push({ kind: 'text', text: text.slice(last, m.index) });
    segments.push({ kind: 'entry', id: m[1] });
    last = m.index + m[0].length;
  }
  if (last < text.length) segments.push({ kind: 'text', text: text.slice(last) });
  return segments.length > 0 ? segments : [{ kind: 'text', text: '' }];
}

/** Inline links live inside a sentence — half the evidence row's 80-char cap,
 *  or a long title becomes a paragraph-wide underline. */
const MAX_INLINE_LABEL = 48;

/** The tappable label for a cited entry: its title, else its date, else a
 *  neutral phrase — never the raw id, never "entry 3". */
export function entryRefLabel(
  id: string,
  evidence: ReadonlyArray<{ id: string; title?: string; createdAt?: Date }>,
): string {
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

/** Card-safe flattening: tokens become their label as plain prose (cards and
 *  share sheets must not carry nested links). */
export function plainEntryRefs(
  text: string,
  evidence: ReadonlyArray<{ id: string; title?: string; createdAt?: Date }>,
): string {
  return splitEntryRefs(text)
    .map((s) => (s.kind === 'text' ? s.text : entryRefLabel(s.id, evidence)))
    .join('');
}
