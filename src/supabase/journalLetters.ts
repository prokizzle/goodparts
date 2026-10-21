/**
 * Unsent letters (GOO-787): the letters written to or as one part, or to one person, newest first,
 * for the "Letters" rows on part and person detail. Import from './journal'.
 *
 * A plain read of `entries`: RLS scopes it to the owner, and the letter columns carry no grant of
 * their own (20260930000001). Nothing here can send, share or address a letter to anyone.
 */
import { supabase, requireSupabaseSession } from './config';
import { rowToLetter, type EntryLetterColumns } from './mappers';
import { isMissingLetterColumnError } from './schemaErrors';
import { fromPostgrestError } from '../utils/errors';
import type { EntryLetter } from '../data/model';
import { vaultGet, vaultLimit, vaultReadsOn } from '../vault/vaultClient';

export interface LetterRow {
  /** The entry the letter is, which its row opens. */
  entryId: string;
  createdAt: string | null;
  title: string | null;
  letter: EntryLetter;
}

const LETTER_SELECT = 'id,created_at,title,letter_kind,letter_part_id,letter_person_id,letter_addressee_name';

type LetterColumn = 'letter_part_id' | 'letter_person_id';

type RawLetterRow = EntryLetterColumns & { id: string; created_at: string | null; title: string | null };

async function listLetters(column: LetterColumn, id: string, limit: number): Promise<LetterRow[]> {
  await requireSupabaseSession();
  if (vaultReadsOn()) {
    const by = column === 'letter_part_id' ? 'part_id' : 'person_id';
    const { items } = await vaultGet<{ items: RawLetterRow[] }>('/letters', { [by]: id, limit: vaultLimit(limit) });
    return items.flatMap(toLetterRow);
  }
  const { data, error } = await supabase
    .from('entries')
    .select(LETTER_SELECT)
    .eq(column, id)
    .order('created_at', { ascending: false })
    .limit(limit);
  // Before the letter migration there are no letters to list, so the rows stay empty rather than
  // failing the part or person screen.
  if (error && isMissingLetterColumnError(error)) return [];
  if (error) throw fromPostgrestError(error);
  return ((data ?? []) as unknown as RawLetterRow[]).flatMap(toLetterRow);
}

/** A row as a LetterRow, or nothing for a row that is not a letter this bundle can label. */
function toLetterRow(row: RawLetterRow): LetterRow[] {
  const letter = rowToLetter(row);
  if (!letter) return [];
  return [{ entryId: row.id, createdAt: row.created_at, title: row.title, letter }];
}

/** Letters to or from one part (to_part / from_part name the part by id). */
export function listLettersForPart(partId: string, limit: number): Promise<LetterRow[]> {
  return listLetters('letter_part_id', partId, limit);
}

/** Letters to one person on the roster (to_person by id; a typed name has no id to match). */
export function listLettersForPerson(personId: string, limit: number): Promise<LetterRow[]> {
  return listLetters('letter_person_id', personId, limit);
}
