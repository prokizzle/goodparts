/**
 * Who a letter can be to (GOO-787): the user's own parts and the people in their life, as the store
 * holds them. Pure.
 *
 * The letter door resolves a part or person id against the caller's own roster and refuses anything
 * else (assert_letter_addressee), so the picker offers only what the roster holds, and a draft whose
 * chosen id has left the roster names no one until a new choice is made.
 *
 * The picker reads no go-deeper consent, so it never offers an exile, as to or as from: writing to
 * or as an exile turns toward the hurt it carries. The part detail stays the only door to one (as
 * the self-finding handoff, GOO-707, and VisitButton, GOO-609), and its link reaches the letter.
 */

import { isSelfName, type UnsentLetterAddressee } from '../../services/unsentLetterAddressee';
import { roleOpenWithoutConsent } from '../visit/visitPrompt';
import { draftAddressee, isPartKind, singleParam, type LetterDraft, type LetterParams } from './letterDraft';

export interface LetterRosterOption {
  readonly id: string;
  readonly name: string;
}

export interface LetterRoster {
  readonly parts: readonly LetterRosterOption[];
  readonly people: readonly LetterRosterOption[];
}

interface RosterPart {
  id: string;
  name: string;
  roleCategory: string;
}

interface RosterMention {
  id: string;
  name: string;
  type: string;
}

const byName = (a: LetterRosterOption, b: LetterRosterOption) => a.name.localeCompare(b.name);
/** A part the letter door can take: named, and not Self (decision 017). */
const namedPart = (name: string) => name.trim() !== '' && !isSelfName(name);
const namedPerson = (name: string) => name.trim() !== '';

/**
 * The parts, by name: a neutral order, since a letter is not a ranking of parts. A part whose name
 * spells Self is left out: Self is not a part (decision 017), and the letter door refuses it. An
 * exile is left out too: the picker reads no go-deeper consent (see the header).
 */
export function letterPartOptions(parts: readonly RosterPart[]): LetterRosterOption[] {
  return parts
    .filter((p) => namedPart(p.name) && roleOpenWithoutConsent(p.roleCategory))
    .map((p) => ({ id: p.id, name: p.name }))
    .sort(byName);
}

/** People only: the letter door refuses a pet, a place or a situation as a person. */
export function letterPersonOptions(mentions: readonly RosterMention[]): LetterRosterOption[] {
  return mentions
    .filter((m) => m.type === 'person' && namedPerson(m.name))
    .map((m) => ({ id: m.id, name: m.name }))
    .sort(byName);
}

/**
 * A part or person a detail screen linked to, which the store may not hold: it keeps only the top
 * parts, and part detail can open any part. Offered by the name the link carried, so the letter the
 * user opened is the one they can write; the letter door still checks it is their own.
 */
export interface LetterLinked {
  readonly part?: LetterRosterOption | null;
  readonly person?: LetterRosterOption | null;
}

function withLinked(
  options: LetterRosterOption[],
  linked: LetterRosterOption | null | undefined,
  allowed: (name: string) => boolean,
): LetterRosterOption[] {
  if (!linked || options.some((o) => o.id === linked.id) || !allowed(linked.name)) return options;
  return [...options, linked].sort(byName);
}

export function letterRoster(
  parts: readonly RosterPart[],
  mentions: readonly RosterMention[],
  linked: LetterLinked = {},
): LetterRoster {
  return {
    parts: withLinked(letterPartOptions(parts), linked.part, namedPart),
    people: withLinked(letterPersonOptions(mentions), linked.person, namedPerson),
  };
}

function linkedOption(id: string | string[] | undefined, name: string | string[] | undefined): LetterRosterOption | null {
  const linkedId = singleParam(id);
  const linkedName = singleParam(name);
  return linkedId === null || linkedName === null ? null : { id: linkedId, name: linkedName };
}

/** The part or person a detail screen's link named, with the name it carried. */
export function linkedFromParams(params: LetterParams): LetterLinked {
  return { part: linkedOption(params.partId, params.partName), person: linkedOption(params.personId, params.personName) };
}

function onRoster(options: readonly LetterRosterOption[], id: string | null): boolean {
  return id !== null && options.some((o) => o.id === id);
}

/**
 * The draft's addressee when it is valid and every id it names is still on the roster, else null.
 * A typed name and a self kind need no roster.
 */
export function rosterAddressee(draft: LetterDraft, roster: LetterRoster): UnsentLetterAddressee | null {
  const addressee = draftAddressee(draft);
  if (addressee === null) return null;
  if (isPartKind(draft.kind)) return onRoster(roster.parts, draft.partId) ? addressee : null;
  if (draft.personId !== null) return onRoster(roster.people, draft.personId) ? addressee : null;
  return addressee;
}

/** The name a draft's addressee goes by, or null for a self kind or no choice yet. */
export function draftAddresseeName(draft: LetterDraft, roster: LetterRoster): string | null {
  if (isPartKind(draft.kind)) return roster.parts.find((p) => p.id === draft.partId)?.name ?? null;
  if (draft.kind !== 'to_person') return null;
  if (draft.personId !== null) return roster.people.find((p) => p.id === draft.personId)?.name ?? null;
  const typed = draft.personName.trim();
  return typed === '' ? null : typed;
}

interface StorePart {
  id: string;
  name: string;
  roleCategory: string;
}

/**
 * The part a saved letter can continue into a Visit with (GOO-601 via GOO-609): a letter to or from
 * a part the store still holds, so VisitButton knows its role and its depth gate. Any other letter
 * ends without one.
 */
export function letterVisitPart(draft: LetterDraft, parts: readonly StorePart[]): StorePart | null {
  if (!isPartKind(draft.kind)) return null;
  return parts.find((p) => p.id === draft.partId) ?? null;
}
