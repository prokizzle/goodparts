import { withoutPostgrestDetail } from '../utils/errors';
import { validateUnsentLetterAddressee, type UnsentLetterAddressee } from './unsentLetterAddressee';

/** assert_letter_addressee's codes; admitRejectionManifest.test.ts holds this to the manifest. */
export const LETTER_ADDRESSEE_REJECTIONS: ReadonlySet<string> = new Set([
  'letter_kind_unknown',
  'letter_addressee_invalid',
  'letter_self_is_not_a_part',
  'letter_part_not_owned',
  'letter_person_not_owned',
]);

/** A roster id the letter RPCs can bind: a uuid, since the columns are uuid-typed. */
const ROSTER_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The letter addressee to submit for a job, or `null` for a take that is not a letter (GOO-786).
 *
 * Re-validated here rather than trusted, because a persisted job is cast from JSON with no field
 * validation: a record from a future or corrupted build could carry any shape. Anything the
 * validator refuses, and a roster id that is not a uuid (the server would reject it as 22P02, a
 * failure the drain could never recover), submits as a plain take — the recording is what matters.
 */
export function addresseeForJob(job: { addressee?: UnsentLetterAddressee | null }): UnsentLetterAddressee | null {
  if (job.addressee == null) return null;
  const result = validateUnsentLetterAddressee(job.addressee);
  if (!result.ok) return null;
  const value = result.value as { partId?: string; personId?: string };
  for (const id of [value.partId, value.personId]) {
    if (id !== undefined && !ROSTER_ID.test(id)) return null;
  }
  return result.value;
}

/**
 * Whether the server refused this take's letter addressee (assert_letter_addressee, GOO-786):
 * the part or person is no longer the user's, or the shape is one the server will not store.
 * Every such code is recoverable in the admission manifest: the take is saved without the letter.
 */
export function shouldDropLetterAddressee(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && LETTER_ADDRESSEE_REJECTIONS.has(withoutPostgrestDetail(message));
}
