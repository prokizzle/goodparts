import type { PromptOption } from './promptGenerator';

export interface PromptSubjectInfo {
  kind: 'part' | 'mention' | 'entry';
  name: string | null;
  frequency: number | null;
}

export type PromptContextLevel = 'profile' | 'quotes' | 'none';

/** ASCII punctuation, and the Unicode punctuation prompts and names commonly carry: curly
 *  quotes and apostrophes, guillemets, hyphens and dashes, the ellipsis, the middle dot and
 *  the inverted marks. */
const BOUNDARY_PUNCTUATION = new Set(
  '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~' + '‘’‚‛“”„‟«»‹›‐‑‒–—―…·¡¿',
);
const WHITESPACE = /\s/;

/**
 * Whether `ch` ends a word: the start or end of the text, whitespace, or punctuation on the
 * allowlist above. Everything else is part of a word, so the match fails closed. A script with
 * no letter case (CJK, Thai, Arabic), a combining mark, an emoji or a surrogate half cannot be
 * told apart from punctuation by a case test, and reading one as a boundary would find a name
 * inside a longer word and reveal a subject the prompt never named. Not `\p{…}`: Hermes support
 * for Unicode property escapes is not something to bet a render on.
 */
const isBoundary = (ch: string | undefined): boolean =>
  ch === undefined || WHITESPACE.test(ch) || BOUNDARY_PUNCTUATION.has(ch);

/** Whether the prompt text names the subject. Whole words only, so "Al" is not found in
 *  "always"; a name with punctuation like "(Mom)" still matches. */
export function textNames(text: string, name: string | null): boolean {
  const n = name?.trim().toLowerCase();
  if (!n) return false;
  const hay = text.toLowerCase();
  for (let i = hay.indexOf(n); i !== -1; i = hay.indexOf(n, i + 1)) {
    if (isBoundary(hay[i - 1]) && isBoundary(hay[i + n.length])) return true;
  }
  return false;
}

/** How much context the detail screen may show. A prompt the text does not name must not
 *  show the part's profile: server prompts avoid the name on purpose so the answer is not
 *  steered by what the system already believes (worker suggest-prompts SYSTEM).
 *
 *  A server prompt (`id !== null`) about a part is therefore always `quotes`. The worker
 *  never names the part, but it does anchor the question in the part's felt quality, and
 *  part names come from the same words: its own example "that watchful voice" would match a
 *  part called "Watchful Voice". Such a match is coincidence, not the prompt naming the part.
 *  A server prompt about a person keeps the text rule, because the worker may use the name. */
export function promptContextLevel(option: PromptOption, info: PromptSubjectInfo | null): PromptContextLevel {
  if (!option.subject) return 'none';
  if (option.subject.kind === 'part' && option.id !== null) return 'quotes';
  if (option.subject.kind !== 'entry' && info && textNames(option.text, info.name)) return 'profile';
  return 'quotes';
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Where a quote-back prompt (GOO-757) comes from, when its text names no subject: its
 *  provenance line on the home card and the detail screen (GOO-988). */
export const QUOTE_SOURCE_LABEL = 'From an earlier entry';

/** The one action a quote-back prompt offers: open the entry its quote came from (GOO-988). */
export const QUOTE_SOURCE_LINK = 'Open entry';

/** That link's accessibility label. It starts with the visible text so a Voice Control
 *  user can say "Tap Open entry" (WCAG 2.5.3, Label in Name). */
export const QUOTE_SOURCE_LINK_LABEL = `${QUOTE_SOURCE_LINK}, where this quote came from`;

/** The line under a prompt card's headline saying where the prompt comes from. It names
 *  the subject only when the prompt text already does (see promptContextLevel).
 *
 *  A quote-back prompt that names nothing is labelled by its quote's source
 *  (QUOTE_SOURCE_LABEL), never by a generic line, so the card says where it came from once
 *  (GOO-988). A named subject still wins: "About <name>" says who it is about. */
export function promptProvenanceLabel(option: PromptOption, info: PromptSubjectInfo | null): string {
  const named = namedSubjectLabel(option, info);
  if (named) return named;
  if (option.quoteBack) return QUOTE_SOURCE_LABEL;
  if (!option.subject) return option.id ? 'Something new to explore' : "Today's question";
  if (option.subject.kind === 'entry') return 'From your first entry';
  return 'From your recent entries';
}

/** The subject's name, when the prompt text names it (promptContextLevel `profile`). */
function namedSubjectLabel(option: PromptOption, info: PromptSubjectInfo | null): string | null {
  if (!option.subject || promptContextLevel(option, info) !== 'profile' || !info?.name) return null;
  const name = capitalize(info.name.trim());
  if (option.subject.kind === 'mention') return `About ${name}`;
  return info.frequency && info.frequency > 1 ? `${name} · came up ${info.frequency} times` : name;
}

/** The loaded name and count for a prompt's subject. A record that is not loaded yields
 *  `name: null`, which labels the card generically. An `insight` subject (never on a
 *  prompt option) is looked up among mentions, finds nothing, and falls back the same way.
 *  `frequency` is optional on both lists because the store's rows (FSPart, FSMention)
 *  declare it so; a missing count resolves to `null`. */
export function resolveSubjectInfo(
  option: PromptOption,
  parts: readonly { id: string; name: string; frequency?: number }[],
  mentions: readonly { id: string; name: string; frequency?: number }[],
): PromptSubjectInfo | null {
  const s = option.subject;
  if (!s) return null;
  if (s.kind === 'entry') return { kind: 'entry', name: null, frequency: null };
  const kind = s.kind === 'part' ? 'part' : 'mention';
  const hit = (kind === 'part' ? parts : mentions).find((r) => r.id === s.id);
  return { kind, name: hit?.name ?? null, frequency: hit?.frequency ?? null };
}

/** A prompt card body's accessible name: "New." first when the card wears the New chip (GOO-911),
 *  so a screen reader hears the mark the eye sees. */
export function promptCardBodyLabel(text: string, provenance: string, isNew: boolean, quote?: string): string {
  return `${isNew ? 'New. ' : ''}${text}${quote ? `, quote: ${quote}` : ''}, ${provenance}`;
}
