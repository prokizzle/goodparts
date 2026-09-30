/**
 * The letter half of a submit_letter_entry / submit_audio_letter_entry call (GOO-786).
 *
 * A letter is private and never sent: these arguments only tell the server how to reflect the
 * take. The server resolves an id against the caller's OWN roster and snapshots its name, and it
 * re-checks the Self backstop (assert_letter_addressee), so this stays a pure mapping. Arguments
 * with no value are omitted rather than sent as null: every one after p_letter_kind has a default.
 */
import type { UnsentLetterAddressee } from '../services/unsentLetterAddressee';

export interface LetterRpcArgs {
  p_letter_kind: UnsentLetterAddressee['kind'];
  p_letter_part_id?: string;
  p_letter_person_id?: string;
  p_letter_name?: string;
}

export function letterRpcArgs(addressee: UnsentLetterAddressee): LetterRpcArgs {
  const fields = addressee as {
    partId?: string;
    pendingPartName?: string;
    personId?: string;
    personName?: string;
  };
  const name = fields.pendingPartName ?? fields.personName;
  return {
    p_letter_kind: addressee.kind,
    ...(fields.partId !== undefined ? { p_letter_part_id: fields.partId } : {}),
    ...(fields.personId !== undefined ? { p_letter_person_id: fields.personId } : {}),
    ...(name !== undefined ? { p_letter_name: name } : {}),
  };
}
