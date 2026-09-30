/**
 * How a letter names who it is to (GOO-787): "To The Critic", "From The Critic", "To Maya", "To my
 * past self". Pure.
 *
 * A saved letter prefers the live roster name by id, so a renamed part shows its new name, as the
 * worker does (backend decision 019); then the name the server took when it was saved; then its
 * kind's own line when neither is there.
 */

import type { EntryLetter } from '../../data/model';
import { formatEntryDate } from '../journal/journalEntrySelectors';
import type { UnsentLetterAddresseeKind } from '../../services/unsentLetterAddressee';
import { LETTER_COPY, LETTER_KIND_LABELS, LETTER_LABELS } from './letterCopy';

interface Named {
  id: string;
  name: string;
}

/** A letter's line for its kind and name. A self kind has no name; a missing or blank one reads generically. */
export function letterAddresseeLabel(kind: UnsentLetterAddresseeKind, name: string | null | undefined): string {
  const trimmed = name?.trim() ?? '';
  if (kind === 'to_self_past' || kind === 'to_self_future' || trimmed === '') return LETTER_KIND_LABELS[kind];
  return kind === 'from_part' ? LETTER_LABELS.from(trimmed) : LETTER_LABELS.to(trimmed);
}

function liveName(letter: EntryLetter, parts: readonly Named[], people: readonly Named[]): string | undefined {
  if (letter.partId !== undefined) return parts.find((p) => p.id === letter.partId)?.name;
  if (letter.personId !== undefined) return people.find((p) => p.id === letter.personId)?.name;
  return undefined;
}

/** A saved letter's line, from the store's parts and mentions. */
export function entryLetterLabel(letter: EntryLetter, parts: readonly Named[], people: readonly Named[]): string {
  return letterAddresseeLabel(letter.kind, liveName(letter, parts, people) || letter.name);
}

/** A letter row's date, as the journal writes one, or the bare word when it cannot be read. */
export function letterRowDate(createdAt: string | null): string {
  const parsed = createdAt ? new Date(createdAt) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? formatEntryDate(parsed).date : LETTER_COPY.undated;
}
