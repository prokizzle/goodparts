/**
 * The first-session hook (GOO-379): once a user's very first recording comes back
 * enriched, lead the home tab's prompt list with a prompt that names something the
 * pipeline found in THAT entry — a part, or a person — and record the next take against it.
 *
 * A first entry currently disappears into the feed as a row like any other. The user
 * spoke into a box, the box thought about it, and the only way to find out is to go
 * looking. Naming their own material back to them, on the surface they are already
 * looking at, is the difference between an app that processed something and an app that
 * listened.
 *
 * ## Why this lives on the prompt card and not in the handoff banner
 *
 * `suggestPromptsStage` is in POST_ENRICHMENT_STAGES: it runs AFTER the entry flips to
 * `enriched`, so at the moment the client first sees an enriched entry the entity prompt
 * does not exist yet — it lands seconds to minutes later over the prompts subscription
 * (`usePromptSync`). The foreground handoff banner is visible for six seconds from that
 * flip, so putting this there would have shown the generic fallback almost every time and
 * the real prompt almost never. The prompt card is persistent, so a late arrival simply
 * appears; that property is what chose the surface.
 *
 * ## Why "first session" is derived from data rather than a flag
 *
 * Two flags were available and both are wrong here. `services/firstCompletionSeen` is
 * already read AND written by `ForegroundHandoff`, so keying off it would mean whichever
 * of the two ran first silently suppressed the other. A new flag of our own would avoid
 * that collision but not the deeper problem: the prompt arrives after an unbounded delay,
 * so any latch that burns on "the session where the entry enriched" throws the moment away
 * for exactly the user whose session ended while the worker was still writing.
 *
 * So there is no flag. The condition is a fact about the data: the user has exactly one
 * entry and it is enriched. That is self-retiring — recording a second entry ends it
 * permanently, without anything having to be written down — and it is idempotent, so it
 * cannot race anything. It also means the hook is still there when they come back, which
 * is the point of a hook.
 *
 * "One entry" means one lived take on the account, not on the loaded page (GOO-784, GOO-621).
 * Imported past writing is not a session and is stamped when it is admitted, so an import can fill
 * the page and push a returning user's takes off it; the server's own list of takes is counted
 * too, and with imports on an incomplete page and no such list, the hook stays quiet.
 *
 * ## Why one entry is enough to prove provenance
 *
 * The ticket asks for something detected in the first entry, and no client-side table maps
 * a part back to the entry it came from. It does not need one: when the catalogue holds
 * exactly one entry, every part and every mention in it was necessarily detected in that
 * entry. The provenance is structural rather than looked up.
 *
 * ## Degrading
 *
 * Returns null far more often than not, and null means the prompt list renders exactly as
 * it would without a lead — no placeholder, no reserved space, no empty state. In
 * particular it returns null during the window where the entry has enriched, parts exist,
 * and the prompt naming one has not arrived yet: the right thing to show while waiting for
 * a prompt is the list that was already there.
 */

import { promptTargetSubject } from '../../data/reflectSubject';
import { isImportedEntry, knownLivedTakes, livedEntries, type LivedTake } from '../../data/entryProvenance';
import type { PromptOption, PromptOptionSource } from './promptGenerator';

/** The entry fields this reads — a structural subset of `JournalEntry`. */
export interface FirstSessionEntry {
  id: string;
  status?: string;
  /** The pipeline's title for the entry. Absent until analysis has run. */
  title?: string;
  transcript?: string;
  /** `entries.source`: an import never counts as a session (decision 017). */
  source?: string;
  /** The parts linked to this entry (`entry_parts`), by name. Absent when none are linked. */
  parts?: readonly { name: string }[];
}

export interface FirstSessionPromptInput {
  /** The loaded feed, newest first. Only its lived takes count; imports sit beside them. */
  entries: readonly FirstSessionEntry[];
  /** Live pipeline statuses, which lead `entry.status` (only refreshed by loadAll). */
  liveStatuses: Readonly<Record<string, { status?: string } | undefined>>;
  /** `name` lets a prompt be traced to the take's own parts when imports sit beside it. */
  parts: readonly { id: string; name?: string }[];
  mentions: readonly { id: string }[];
  /** The record-answerable server prompts, priority-ordered (already filtered). */
  prompts: readonly PromptOptionSource[];
  /**
   * The newest lived takes as the server lists them, apart from the feed. Null or absent when they
   * could not be read (or on the Firebase path): then the page is all there is.
   */
  livedTakes?: readonly LivedTake[] | null;
  /** Whether the feed has older entries than the page holds. */
  hasMoreEntries?: boolean;
}

/**
 * How much of a transcript stands in for the entry in a prompt.
 *
 * Far shorter than `reflectSubject`'s 160-character excerpt, and deliberately a separate
 * constant rather than a shared one: that excerpt is a subtitle on a modal with a line to
 * spare, this is quoted inside a question set in 19pt on a prompt card, where a long
 * quotation stops reading as a question at all.
 */
export const FIRST_SESSION_EXCERPT_CHARS = 60;

/** Whitespace and sentence punctuation at the end of a quotation. */
const TRAILING_PUNCTUATION = /[\s.,;:!?…]+$/u;

/**
 * A short, whole-word phrase from the entry, ready to sit inside quotation marks.
 *
 * The trailing punctuation is stripped rather than kept, which is the whole reason this
 * is not a plain slice: a transcript sentence ends in a full stop, and quoting it verbatim
 * inside a sentence of our own produced `you said “… all evening.”.` — a defect nothing in
 * the suite can see and everyone reading the card can. Both templates below therefore close
 * on the quotation mark and let their own question mark end the line.
 *
 * Returns an empty string when nothing survives (a transcript of pure punctuation), which
 * the caller reads as "nothing to quote".
 */
function quotable(text: string): string {
  const trimmed = text.trim();
  if (trimmed.length <= FIRST_SESSION_EXCERPT_CHARS) {
    return trimmed.replace(TRAILING_PUNCTUATION, '');
  }
  const cut = trimmed.slice(0, FIRST_SESSION_EXCERPT_CHARS);
  const lastSpace = cut.lastIndexOf(' ');
  // Cut at the last word boundary so the quotation does not end mid-word. A single
  // unbroken run longer than the limit (no space to cut at) is truncated as-is.
  const kept = (lastSpace > 0 ? cut.slice(0, lastSpace) : cut).replace(TRAILING_PUNCTUATION, '');
  // Empty check before the ellipsis, or the two paths disagree: a SHORT punctuation-only
  // transcript returns '' and a LONG one returned '…', which is truthy — so the caller
  // would have quoted it and the card would read: What else was going on when you said "…"?
  // The contract above says nothing survives; both paths now say it the same way.
  return kept ? `${kept}…` : '';
}

/**
 * The fallback when the first entry yielded no part and no person: a prompt about the
 * entry itself.
 *
 * Not the generic daily prompt, which is grounded in nothing and would read as the app
 * having found nothing to say — the exact impression this feature exists to prevent on the
 * one occasion it matters most. Quoting the entry's own title, or failing that the user's
 * own words, keeps the "it listened" signal even when the analysis surfaced no entities.
 *
 * The subject is the entry, so the follow-up take is still stored against something and
 * the two are linked for later analysis.
 *
 * Returns null when there is nothing to quote at all. An entry with neither a title nor a
 * transcript is not a real state the pipeline produces, but inventing warmth about an
 * entry we cannot describe is worse than showing the ordinary card.
 */
function entryGroundedPrompt(entry: FirstSessionEntry): PromptOption | null {
  const subject = { kind: 'entry' as const, id: entry.id };
  // The pipeline's title first — a tidy noun phrase, and the entry's own subject in the
  // user's terms. The transcript is the fallback because a raw fragment is a rougher thing
  // to quote, not because it is less true; it is the strongest possible evidence of having
  // listened, being the user's own words.
  const topic = quotable(entry.title ?? '');
  if (topic) return { id: null, text: `What more is there to “${topic}”?`, subject };

  const spoken = quotable(entry.transcript ?? '');
  if (spoken) return { id: null, text: `What else was going on when you said “${spoken}”?`, subject };

  return null;
}

/**
 * The prompt to lead the home tab's prompt list with, or null to leave the list exactly as
 * it is.
 *
 * Scans the priority-ordered prompts for the first whose target resolves to a part or a
 * mention the user actually has. Resolving rather than trusting the target matters: a
 * prompt outlives the thing it names — a part can be merged away or renamed out from under
 * it — and leading with a question about something no longer in the catalogue would make
 * the app look like it was talking about someone else's data.
 */
export function firstSessionPrompt(input: FirstSessionPromptInput): PromptOption | null {
  // Imported past writing is not a session (GOO-621): the first real take still gets its hook.
  const lived = livedEntries(input.entries);
  if (lived.length !== 1) return null;
  const entry = lived[0];
  const withImports = input.entries.some(isImportedEntry);
  // "One take" is a fact about the account, not the page. Imports are stamped when admitted, so one
  // can fill the page and push a veteran's takes off it (GOO-784): count the server's list of takes
  // too, and with imports on an incomplete page and no list to check, assume there is more.
  if (knownLivedTakes(input.entries, input.livedTakes).length !== 1) return null;
  if (withImports && input.hasMoreEntries && !input.livedTakes) return null;
  // With imports beside the take, "one entry, so every part came from it" no longer holds: the
  // import's people, and any part kept from it, are in the catalogue too. The server stamps no
  // prompt with the entry that raised it (a quote-back's source is always an older entry), so the
  // proof is the take's own `entry_parts`: a part prompt counts only when its part is linked to the
  // take. A person prompt cannot be traced that way, so it is skipped.
  const takePartNames = new Set((entry.parts ?? []).map((p) => p.name.trim().toLowerCase()));
  // The live status leads the entry's own, which is only refreshed by a full reload — the
  // same precedence the entry screen and the handoff use. Without it this would wait for a
  // reload to notice an enrichment it is already watching.
  const status = input.liveStatuses[entry.id]?.status ?? entry.status;
  if (status !== 'enriched') return null;

  const partIds = new Set(
    input.parts.filter((p) => !withImports || takePartNames.has((p.name ?? '').trim().toLowerCase())).map((p) => p.id),
  );
  const mentionIds = new Set(withImports ? [] : input.mentions.map((m) => m.id));

  for (const prompt of input.prompts) {
    const subject = promptTargetSubject(prompt.targetKind, prompt.targetId);
    if (!subject) continue;
    const known = subject.kind === 'part' ? partIds : mentionIds;
    // Matched within the kind, not across both sets: ids are unique per table, but a
    // person prompt that resolved against a part would attach the take to the wrong row
    // and there is nothing downstream that would ever notice.
    if (known.has(subject.id)) return { id: prompt.id, text: prompt.text, subject };
  }

  // Something WAS detected, but no prompt names it yet — the normal post-enrichment
  // window described at the top of this file. The prompt is coming; show nothing new
  // until it does rather than filling the space with a lesser question. With imports, only the
  // take's own parts say a prompt is coming; with none linked, the take itself is the subject.
  if (partIds.size > 0 || mentionIds.size > 0) return null;

  return entryGroundedPrompt(entry);
}
