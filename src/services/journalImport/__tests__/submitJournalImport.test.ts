import { fromPostgrestError } from '../../../utils/errors';
import { reviewJournalImport, type ImportReviewReady } from '../importReview';
import { submitJournalImport, type SubmitImportDeps } from '../submitJournalImport';
import { CollectionGrantRequiredError } from '../../collectionGrant';

// The gate's real error class is used; the consent store behind it is never reached here.
jest.mock('../../transcriptionPreference', () => ({ hasCloudConsentForTake: jest.fn() }));

const WORDS = 'a synthetic morning page about the garden';

function readyReview(): ImportReviewReady {
  const review = reviewJournalImport({
    ok: true,
    format: 'dayone_json',
    entries: [{ text: WORDS, occurredAt: '2024-05-06T12:00:00.000Z', sourceFormat: 'dayone_json', parseWarnings: [] }],
    warnings: [],
  });
  if (review.kind !== 'ready') throw new Error('expected ready');
  return review;
}

function deps(over: Partial<SubmitImportDeps> = {}): SubmitImportDeps & { importEntries: jest.Mock; requireGrant: jest.Mock } {
  return {
    requireGrant: jest.fn().mockResolvedValue(undefined),
    importEntries: jest.fn().mockResolvedValue('batch-1'),
    ...over,
  } as SubmitImportDeps & { importEntries: jest.Mock; requireGrant: jest.Mock };
}

describe('submitJournalImport: consent first (GOO-918)', () => {
  it.each(['missing', 'unknown'] as const)('uploads nothing when the grant is %s', async (status) => {
    const d = deps({ requireGrant: jest.fn().mockRejectedValue(new CollectionGrantRequiredError(status)) });
    await expect(submitJournalImport({ uid: 'user-a', review: readyReview(), clientKey: 'k1' }, d)).resolves.toEqual({ kind: 'consent_required', status });
    expect(d.requireGrant).toHaveBeenCalledWith('user-a');
    expect(d.importEntries).not.toHaveBeenCalled();
  });

  it('uploads nothing when the gate throws anything else: it fails closed as unknown', async () => {
    const d = deps({ requireGrant: jest.fn().mockRejectedValue(new Error('storage')) });
    await expect(submitJournalImport({ uid: 'user-a', review: readyReview(), clientKey: 'k1' }, d)).resolves.toEqual({
      kind: 'consent_required',
      status: 'unknown',
    });
    expect(d.importEntries).not.toHaveBeenCalled();
  });

  it('with the grant, sends the reviewed payload as journal_export under the minting account', async () => {
    const d = deps();
    const review = readyReview();
    await expect(submitJournalImport({ uid: 'user-a', review, clientKey: 'k1' }, d)).resolves.toEqual({ kind: 'admitted', batchId: 'batch-1' });
    expect(d.importEntries).toHaveBeenCalledWith({
      sourceKind: 'journal_export',
      entries: [{ text: WORDS, occurred_at: '2024-05-06T12:00:00.000Z' }],
      clientKey: 'k1',
      expectedUid: 'user-a',
    });
  });

  it('turns a server refusal into its kind', async () => {
    const error = fromPostgrestError({ message: 'import_limit_reached', code: 'P0001' });
    const d = deps({ importEntries: jest.fn().mockRejectedValue(error) });
    await expect(submitJournalImport({ uid: 'user-a', review: readyReview(), clientKey: 'k1' }, d)).resolves.toEqual({
      kind: 'refused',
      refusal: { kind: 'already_imported', code: 'import_limit_reached', entryIndex: null, retryable: false, report: false },
      error,
    });
  });

  // GOO-1020: the reviewed import is kept and offered again, as when the grant cannot be checked.
  it('reads the server refusing for want of a recorded grant as an unknown grant', async () => {
    const error = fromPostgrestError({ message: 'collection_grant_missing', code: 'P0001' });
    const d = deps({ importEntries: jest.fn().mockRejectedValue(error) });
    await expect(submitJournalImport({ uid: 'user-a', review: readyReview(), clientKey: 'k1' }, d)).resolves.toEqual({
      kind: 'consent_required',
      status: 'unknown',
    });
  });
});
