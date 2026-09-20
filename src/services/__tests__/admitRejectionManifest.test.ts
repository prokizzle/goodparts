import manifest from '../admit-rejection-codes.json';
import { PRE_INSERT_SERVER_REJECTIONS } from '../audioCleanupPolicy';

/**
 * The app half of a generated monorepo contract (GOO-429).
 *
 * `PRE_INSERT_SERVER_REJECTIONS` is a client-side mirror of a server-side fact,
 * and that shape is exactly how GOO-429 happened: a migration added three new
 * pre-insert raises, the obligation to mirror them lived only in a comment, and
 * the same author wrote both halves in one session and still missed it.
 *
 * So the fact is written down once, in
 * `backend/supabase/manifests/admit-rejection-codes.json`, next to its migrations. A check there
 * (`scripts/check-migration-hygiene.mjs`) parses every `raise exception` reachable
 * from the current effective admit RPCs and fails if the manifest has not
 * classified one — so the manifest cannot fall behind the SQL. The file below is a
 * committed copy of it, and this test fails if the whitelist has fallen behind the
 * copy.
 *
 * Neither half is sufficient alone. Without the check, the manifest rots; without
 * this test, the manifest is a document nobody reads.
 *
 * When these disagree, the manifest is right and the whitelist is stale: update
 * the whitelist, then run `node scripts/generate-app-contracts.mjs` at the repo
 * root after the migration hygiene check is green. Required CI checks every byte.
 */
type Meta = { provesNoEntryRow: boolean; recoverable?: boolean };

/**
 * Safe to discard the upload = proves no entry row AND not recoverable.
 *
 * `provesNoEntryRow` alone was the whole test until `account_claimed` (GOO-594),
 * which proves no row yet leaves the take unstored: the caller can sign in again
 * and resubmit, so deleting its audio loses a recording. The two questions look
 * identical until a rejection is recoverable.
 */
const provesNoEntryRow = Object.entries(manifest.codes)
  .filter(([, meta]) => (meta as Meta).provesNoEntryRow && !(meta as Meta).recoverable)
  .map(([code]) => code);

describe('admit rejection manifest', () => {
  it('classifies enough codes to be a real inventory rather than a stub', () => {
    // Guards against a truncated or half-written copy quietly satisfying the
    // set-equality assertion below.
    expect(Object.keys(manifest.codes).length).toBeGreaterThanOrEqual(16);
    expect(provesNoEntryRow.length).toBeGreaterThan(0);
  });

  it('whitelists exactly the codes the server proves leave no entry row', () => {
    expect([...PRE_INSERT_SERVER_REJECTIONS].sort()).toEqual([...provesNoEntryRow].sort());
  });

  it('never whitelists a code the manifest marks as possibly referencing an entry', () => {
    // Stated separately from the equality above because THIS is the direction that
    // costs a user their recording. A wrong extra entry in the whitelist deletes
    // audio a live entry points at; a missing one only leaves an orphaned object.
    for (const [code, meta] of Object.entries(manifest.codes)) {
      if (!(meta as { provesNoEntryRow: boolean }).provesNoEntryRow) {
        expect(PRE_INSERT_SERVER_REJECTIONS.has(code)).toBe(false);
      }
    }
  });

  it('never whitelists a recoverable code, however certain the server is that no row exists', () => {
    // The failure this guards is specific: a code marked provesNoEntryRow would previously have
    // been added to the whitelist by the equality assertion above, and the client would then
    // delete audio for a take the user could still have resubmitted.
    const recoverable = Object.entries(manifest.codes)
      .filter(([, meta]) => (meta as Meta).recoverable)
      .map(([code]) => code);
    expect(recoverable.length).toBeGreaterThan(0);
    for (const code of recoverable) {
      expect(PRE_INSERT_SERVER_REJECTIONS.has(code)).toBe(false);
    }
  });

  it('keeps the un-suffixed subject codes out and the _no_entry ones in', () => {
    // The specific pair GOO-429 turned on, spelled out so a future reader sees the
    // asymmetry without having to reconstruct it from the manifest.
    for (const base of ['subject_incomplete', 'subject_kind_unknown', 'subject_not_owned']) {
      expect(PRE_INSERT_SERVER_REJECTIONS.has(base)).toBe(false);
      expect(PRE_INSERT_SERVER_REJECTIONS.has(`${base}_no_entry`)).toBe(true);
    }
  });
});
