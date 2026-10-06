import { fromPostgrestError } from '../../utils/errors';
import manifest from '../admit-rejection-codes.json';
import {
  addresseeForJob,
  LETTER_ADDRESSEE_REJECTIONS,
  shouldDropLetterAddressee,
} from '../transcriptionQueueLetterRules';
import type { TranscriptionJob } from '../transcriptionQueue';

// GOO-786: a letter take carries its addressee on the job, and the drain reads it only through
// addresseeForJob, because a persisted job comes back from storage unvalidated.

const PART_ID = '5b1c0f7e-3c1a-4c7e-9a52-0e3f4c2b8d11';
const asJob = (addressee: unknown): Pick<TranscriptionJob, 'addressee'> =>
  ({ addressee }) as Pick<TranscriptionJob, 'addressee'>;

describe('addresseeForJob', () => {
  it('reads a job persisted before the field existed as no letter', () => {
    expect(addresseeForJob({})).toBeNull();
  });

  it('reads a stored null as no letter', () => {
    expect(addresseeForJob({ addressee: null })).toBeNull();
  });

  it.each([
    ['a roster part', { kind: 'to_part', partId: PART_ID }],
    ['a pending part', { kind: 'from_part', pendingPartName: 'The Tidier' }],
    ['a roster person', { kind: 'to_person', personId: PART_ID.toUpperCase() }],
    ['a named person', { kind: 'to_person', personName: 'Sam' }],
    ['a past self', { kind: 'to_self_past' }],
    ['a future self', { kind: 'to_self_future' }],
  ])('keeps %s', (_label, addressee) => {
    expect(addresseeForJob(asJob(addressee))).toEqual(addressee);
  });

  it('returns the validator\'s trimmed copy', () => {
    expect(addresseeForJob(asJob({ kind: 'to_person', personName: '  Sam  ' }))).toEqual({ kind: 'to_person', personName: 'Sam' });
  });

  it.each([
    ['an unknown kind', { kind: 'to_mars' }],
    ['a delivery field', { kind: 'to_person', personName: 'Sam', sendAt: 1 }],
    ['a part with no addressee', { kind: 'to_part' }],
    ['a string, not an object', 'to_part'],
  ])('drops %s, a stored value that fails validation', (_label, addressee) => {
    expect(addresseeForJob(asJob(addressee))).toBeNull();
  });

  it.each(['Self', ' Myself. ', 'The Self'])('drops a part letter addressed to %j (Self is not a part)', (name) => {
    expect(addresseeForJob(asJob({ kind: 'to_part', pendingPartName: name }))).toBeNull();
  });

  it.each([
    ['a part id', { kind: 'to_part', partId: 'part-7' }],
    ['a person id', { kind: 'to_person', personId: 'person-1' }],
  ])('drops %s the uuid-typed column could never bind', (_label, addressee) => {
    expect(addresseeForJob(asJob(addressee))).toBeNull();
  });
});

describe('shouldDropLetterAddressee', () => {
  it.each([...LETTER_ADDRESSEE_REJECTIONS])('recognises %s, bare and as fromPostgrestError renders it', (code) => {
    expect(shouldDropLetterAddressee(new Error(code))).toBe(true);
    const sqlstate = code.endsWith('_not_owned') ? '42501' : '22023';
    expect(shouldDropLetterAddressee(fromPostgrestError({ message: code, code: sqlstate }))).toBe(true);
  });

  it.each([
    ['another rejection', new Error('subject_not_owned')],
    ['a code merely starting like one', new Error('letter_part_not_owned_extra')],
    ['a message that is not a string', { message: 42 }],
    ['a non-object', 'letter_part_not_owned'],
    ['null', null],
  ])('ignores %s', (_label, error) => {
    expect(shouldDropLetterAddressee(error)).toBe(false);
  });

  it('knows exactly the codes the manifest says assert_letter_addressee raises', () => {
    const fromManifest = Object.entries(manifest.codes)
      .filter(([, entry]) => (entry.raisedIn as string[]).includes('assert_letter_addressee'))
      .map(([code]) => code)
      .sort();
    expect([...LETTER_ADDRESSEE_REJECTIONS].sort()).toEqual(fromManifest);
  });

  it('is never a code that lets the client delete uploaded audio', () => {
    for (const code of LETTER_ADDRESSEE_REJECTIONS) {
      const entry = (manifest.codes as Record<string, { provesNoEntryRow: boolean; recoverable: boolean }>)[code];
      expect(entry).toMatchObject({ provesNoEntryRow: false, recoverable: true });
    }
  });
});
