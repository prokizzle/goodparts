/**
 * An unsent letter being composed (GOO-787): who it is to, and the words. Pure: every change returns
 * a new draft, and the screen passes the clock in.
 *
 * The addressee always goes through validateUnsentLetterAddressee (GOO-782), so the draft can never
 * build one the letter door would refuse for its shape, and it has no field that could carry a
 * delivery: a letter is private and never sent.
 */

import {
  UNSENT_LETTER_ADDRESSEE_KINDS,
  validateUnsentLetterAddressee,
  type UnsentLetterAddressee,
  type UnsentLetterAddresseeKind,
} from '../../services/unsentLetterAddressee';

/** Typed, or recorded whole and transcribed after the stop. */
export type LetterMode = 'write' | 'record';

export interface LetterDraft {
  readonly kind: UnsentLetterAddresseeKind | null;
  /** A roster part, for to_part and from_part. */
  readonly partId: string | null;
  /** A roster person, for to_person. Cleared when a name is typed. */
  readonly personId: string | null;
  /** A typed name, for to_person. Cleared when a roster person is chosen. */
  readonly personName: string;
  readonly mode: LetterMode;
  readonly text: string;
}

export const EMPTY_LETTER_DRAFT: LetterDraft = Object.freeze({
  kind: null,
  partId: null,
  personId: null,
  personName: '',
  mode: 'write',
  text: '',
});

/**
 * The server's minimum for a typed take (submit_entry, GOO-548): five whitespace-separated words,
 * counted as its regexp_matches('\S+') counts them.
 */
export const LETTER_MIN_WORDS = 5;

/** A bound on the field only, so a paste cannot grow without end. The server sets no cap. */
export const LETTER_TEXT_MAX = 20000;

export function isLetterKind(value: unknown): value is UnsentLetterAddresseeKind {
  return (UNSENT_LETTER_ADDRESSEE_KINDS as readonly unknown[]).includes(value);
}

export function isPartKind(kind: UnsentLetterAddresseeKind | null): kind is 'to_part' | 'from_part' {
  return kind === 'to_part' || kind === 'from_part';
}

export function isSelfKind(kind: UnsentLetterAddresseeKind | null): kind is 'to_self_past' | 'to_self_future' {
  return kind === 'to_self_past' || kind === 'to_self_future';
}

/** A part stays chosen between to_part and from_part; anything else the new kind cannot use goes. */
export function withKind(draft: LetterDraft, kind: UnsentLetterAddresseeKind): LetterDraft {
  if (draft.kind === kind) return draft;
  const person = kind === 'to_person';
  return {
    ...draft,
    kind,
    partId: isPartKind(kind) ? draft.partId : null,
    personId: person ? draft.personId : null,
    personName: person ? draft.personName : '',
  };
}

export function withPart(draft: LetterDraft, partId: string): LetterDraft {
  return { ...draft, partId };
}

/** Choosing someone from the roster replaces a typed name. */
export function withPerson(draft: LetterDraft, personId: string): LetterDraft {
  return { ...draft, personId, personName: '' };
}

/** Typing a name replaces a roster choice. */
export function withPersonName(draft: LetterDraft, personName: string): LetterDraft {
  return { ...draft, personName, personId: null };
}

export function withMode(draft: LetterDraft, mode: LetterMode): LetterDraft {
  return { ...draft, mode };
}

export function withText(draft: LetterDraft, text: string): LetterDraft {
  return { ...draft, text };
}

function addresseeCandidate(draft: LetterDraft): Record<string, unknown> | null {
  const { kind } = draft;
  if (kind === null) return null;
  if (isPartKind(kind)) return draft.partId === null ? { kind } : { kind, partId: draft.partId };
  if (kind === 'to_person') {
    if (draft.personId !== null) return { kind, personId: draft.personId };
    return draft.personName === '' ? { kind } : { kind, personName: draft.personName };
  }
  return { kind };
}

/** The draft's addressee, validated, or null while it names no one the letter door would take. */
export function draftAddressee(draft: LetterDraft): UnsentLetterAddressee | null {
  const candidate = addresseeCandidate(draft);
  if (candidate === null) return null;
  const result = validateUnsentLetterAddressee(candidate);
  return result.ok ? result.value : null;
}

export function canContinue(draft: LetterDraft): boolean {
  return draftAddressee(draft) !== null;
}

/** Words as the server counts them: runs of non-whitespace. */
export function letterWordCount(text: string): number {
  return text.match(/\S+/g)?.length ?? 0;
}

export function meetsMinimumWords(text: string): boolean {
  return letterWordCount(text) >= LETTER_MIN_WORDS;
}

export interface LetterStart {
  /** submit_entry's idempotency key: a retry of the same typed letter resolves to one entry. */
  readonly clientKey: string;
  /** The recording flow's key for this letter's takes, which reports each take's save under it. */
  readonly promptKey: string;
}

/**
 * Minted when the screen opens, and again on every account switch that restarts it, so a claimed
 * account's earlier letter can never answer a new one's key.
 */
export function letterStart(nowMs: number): LetterStart {
  const clientKey = `letter:${nowMs}`;
  return { clientKey, promptKey: clientKey };
}

export interface LetterParams {
  kind?: string | string[];
  partId?: string | string[];
  partName?: string | string[];
  personId?: string | string[];
  personName?: string | string[];
}

/** One route param's value, or null for an absent, empty or repeated one. */
export function singleParam(value: string | string[] | undefined): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * The draft a link opens with: part detail opens a letter to its part, person detail to its person.
 * Anything the kind cannot use, or an unknown kind, is ignored rather than trusted; the roster
 * lookup happens where the draft is shown.
 */
export function draftFromParams(params: LetterParams): LetterDraft {
  const kind = singleParam(params.kind);
  if (!isLetterKind(kind)) return EMPTY_LETTER_DRAFT;
  const draft = withKind(EMPTY_LETTER_DRAFT, kind);
  const partId = singleParam(params.partId);
  const personId = singleParam(params.personId);
  if (isPartKind(kind) && partId !== null) return withPart(draft, partId);
  if (kind === 'to_person' && personId !== null) return withPerson(draft, personId);
  return draft;
}
