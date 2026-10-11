/**
 * Which parts and people to offer for review after a single-entry delete (GOO-1041), and the small
 * rules the review screen runs on. Pure: the facts come from a server read made after the delete
 * (supabase/entryDeleteReviewReads.ts), never from the store's cached lists.
 *
 * A row is offered only when it still exists, no entry links it any more, and the user never
 * shaped it by hand. Shaped by hand means:
 *   - a part: its description was written by the user, or is not proven model-written, a
 *     relationship touching it carries a user verdict, or it was confirmed from a suggestion or an
 *     import. description_set_by alone is not proof: the migration that added it defaulted every
 *     existing part to 'model', the user's descriptions too. description_model_written_at is the
 *     proof (backend decision 032), and a description without it counts as the user's;
 *   - a person: its relationship was set by the user, or it was renamed (rename_person records the
 *     old spelling in name_aliases, and a merge records the absorbed one there too).
 * Only kind 'person' is offered: the approved words say "people", and a pet or a place is not one.
 */

/** What the server says about a candidate part after the delete. Absent from the read = gone. */
export interface ReviewPartFacts {
  id: string;
  name: string;
  descriptionSetBy: string | null;
  /** It has a description that is not blank. */
  hasDescription: boolean;
  /** description_model_written_at is set: the model is proven to have written the description. */
  descriptionModelWritten: boolean;
  /** entry_parts rows still linking it. */
  linkCount: number;
  /** Some part_relationships row touching it has a non-null user_verdict. */
  hasUserVerdict: boolean;
  /** Some part_suggestions row has resolved_part_id = it. */
  confirmedFromSuggestion: boolean;
}

/** What the server says about a candidate person after the delete. Absent from the read = gone. */
export interface ReviewPersonFacts {
  id: string;
  name: string;
  kind: string | null;
  relationshipSetBy: string | null;
  nameAliases: readonly string[];
  /** entry_persons rows still naming it. */
  linkCount: number;
}

export interface ReviewFacts {
  parts: readonly ReviewPartFacts[];
  persons: readonly ReviewPersonFacts[];
}

export type ReviewItemKind = 'part' | 'person';

export interface ReviewItem {
  kind: ReviewItemKind;
  id: string;
  name: string;
}

export interface ReviewCandidates {
  partIds: string[];
  personIds: string[];
}

/** The entry's part and person ids, deduplicated, read when the delete confirm opens. */
export function reviewCandidates(
  parts: readonly { partId: string }[],
  persons: readonly { personId: string | null }[],
): ReviewCandidates {
  return {
    partIds: [...new Set(parts.map((p) => p.partId))],
    personIds: [...new Set(persons.flatMap((p) => (p.personId ? [p.personId] : [])))],
  };
}

export function hasReviewCandidates(c: ReviewCandidates): boolean {
  return c.partIds.length > 0 || c.personIds.length > 0;
}

function partShapedByHand(p: ReviewPartFacts): boolean {
  const descriptionByHand = p.descriptionSetBy === 'user' || (p.hasDescription && !p.descriptionModelWritten);
  return descriptionByHand || p.hasUserVerdict || p.confirmedFromSuggestion;
}

function personShapedByHand(p: ReviewPersonFacts): boolean {
  return p.relationshipSetBy === 'user' || p.nameAliases.length > 0;
}

function byName(a: ReviewItem, b: ReviewItem): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) || a.id.localeCompare(b.id);
}

/** The rows to offer: parts then people, each by name. Empty means offer no review. */
export function reviewItems(facts: ReviewFacts): ReviewItem[] {
  const parts = facts.parts
    .filter((p) => p.linkCount === 0 && !partShapedByHand(p))
    .map((p): ReviewItem => ({ kind: 'part', id: p.id, name: p.name }))
    .sort(byName);
  const persons = facts.persons
    .filter((p) => p.kind === 'person' && p.linkCount === 0 && !personShapedByHand(p))
    .map((p): ReviewItem => ({ kind: 'person', id: p.id, name: p.name }))
    .sort(byName);
  return [...parts, ...persons];
}

/** The rows that can be offered: without delete_person a person cannot be deleted, so none is. */
export function offerableItems(items: readonly ReviewItem[], personDeleteUnavailable: boolean): ReviewItem[] {
  return personDeleteUnavailable ? items.filter((i) => i.kind === 'part') : [...items];
}

/** A row's key in the screen's choices. Part and person ids come from different tables. */
export function reviewItemKey(item: { kind: ReviewItemKind; id: string }): string {
  return `${item.kind}:${item.id}`;
}

/** A row's choice. A row starts with neither: nothing is chosen until the user chooses. */
export type ReviewChoice = 'keep' | 'delete';
export type ReviewChoices = ReadonlyMap<string, ReviewChoice>;

/** The rows marked Delete, in list order. */
export function selectedForDelete(items: readonly ReviewItem[], choices: ReviewChoices): ReviewItem[] {
  return items.filter((item) => choices.get(reviewItemKey(item)) === 'delete');
}

/** The choices with one row's choice set. A new map: the screen's state is replaced, not changed. */
export function withChoice(choices: ReviewChoices, item: ReviewItem, choice: ReviewChoice): Map<string, ReviewChoice> {
  return new Map(choices).set(reviewItemKey(item), choice);
}

/** The ids of these rows, to read again or to check after a delete. */
export function itemCandidates(items: readonly { kind: ReviewItemKind; id: string }[]): ReviewCandidates {
  return {
    partIds: items.filter((i) => i.kind === 'part').map((i) => i.id),
    personIds: items.filter((i) => i.kind === 'person').map((i) => i.id),
  };
}

/**
 * The rows still worth showing after a fresh read: those the read still offers, with its names. A
 * rename or a merge on the detail screen shapes a row by hand, and a delete there removes it, so
 * either drops it.
 */
export function refreshedItems(current: readonly ReviewItem[], fresh: readonly ReviewItem[]): ReviewItem[] {
  const shown = new Set(current.map(reviewItemKey));
  return fresh.filter((item) => shown.has(reviewItemKey(item)));
}

/** The choices of the rows still shown; a dropped row's choice goes with it. */
export function choicesFor(items: readonly ReviewItem[], choices: ReviewChoices): Map<string, ReviewChoice> {
  const keys = new Set(items.map(reviewItemKey));
  return new Map([...choices].filter(([key]) => keys.has(key)));
}
