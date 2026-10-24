import {
  REANALYZE_QUOTA_MARKER,
  REANALYZE_QUOTA_MESSAGE,
  isReanalyzeQuotaRefusal,
  retryOutcome,
} from '../reanalyzeGate';
import { CollectionGrantRequiredError } from '../collectionGrant';

const FALLBACK = 'Generic copy.';

let mockDeleteCopyReviewed = true;
// defineProperty, not a getter in a spread literal, which the spread helper reads once at mock time.
jest.mock('../../components/journal/deleteEntryCopy', () => {
  const actual = { ...jest.requireActual('../../components/journal/deleteEntryCopy') };
  return Object.defineProperty(actual, 'DELETE_ENTRY_COPY_REVIEWED', { get: () => mockDeleteCopyReviewed });
});

beforeEach(() => {
  mockDeleteCopyReviewed = true;
});

// The shape fromPostgrestError actually produces: the marker plus the appended code.
const quotaError = () => new Error(`${REANALYZE_QUOTA_MARKER} [code=P0001]`);

describe('isReanalyzeQuotaRefusal', () => {
  it('recognises the refusal inside the decorated PostgREST message', () => {
    expect(isReanalyzeQuotaRefusal(quotaError())).toBe(true);
  });

  it('does not recognise an ordinary failure', () => {
    expect(isReanalyzeQuotaRefusal(new Error('Network request failed'))).toBe(false);
  });

  it('does not recognise a non-Error, which a rejected promise can carry', () => {
    expect(isReanalyzeQuotaRefusal(REANALYZE_QUOTA_MARKER)).toBe(false);
    expect(isReanalyzeQuotaRefusal(null)).toBe(false);
  });
});

describe('retryOutcome', () => {
  it('gives the limit its own copy and keeps it out of Sentry', () => {
    // The point of the whole module: a user who spent their five re-runs is not a fault
    // report, and must not be told their connection is broken.
    expect(retryOutcome(quotaError(), FALLBACK)).toEqual({
      message: REANALYZE_QUOTA_MESSAGE,
      report: false,
    });
  });

  it('reports a real failure with the surface’s own fallback copy', () => {
    expect(retryOutcome(new Error('Network request failed'), FALLBACK)).toEqual({
      message: FALLBACK,
      report: true,
    });
  });

  it('reports a thrown non-Error rather than swallowing it', () => {
    expect(retryOutcome('boom', FALLBACK)).toEqual({ message: FALLBACK, report: true });
  });
});

// GOO-684: reanalyze_entry is one of the four RPCs that refuse a withdrawn account, so this
// surface receives that refusal too. Like the quota it is a policy working, not a fault: words
// rather than the bare code, and no Sentry event.
it('treats a consent withdrawal as a refusal, not a fault', () => {
  const outcome = retryOutcome(new Error('processing_withdrawn [code=P0001]'), 'fallback');
  expect(outcome.report).toBe(false);
  expect(outcome.message).not.toContain('processing_withdrawn');
  expect(outcome.message.toLowerCase()).toContain('existing entries');
});

// GOO-1040: while an entry carries a delete stamp (a delete answered 'kept', or a cancel still
// owed), reanalyze_entry refuses with entry_deleting. A refusal working as designed stays out of
// Sentry, and says what finishes it (GRK-17), on either surface.
describe('retryOutcome on an entry being deleted', () => {
  const BEING_DELETED = 'This entry is being deleted. Delete it again to finish.';

  it('says the entry is being deleted, and keeps it out of Sentry, bare or as fromPostgrestError renders it', () => {
    expect(retryOutcome(new Error('entry_deleting'), FALLBACK)).toEqual({ message: BEING_DELETED, report: false });
    expect(retryOutcome(new Error('entry_deleting [code=P0001]'), FALLBACK)).toEqual({
      message: BEING_DELETED,
      report: false,
    });
  });

  it('keeps the surface’s own line while the copy is unreviewed', () => {
    mockDeleteCopyReviewed = false;
    expect(retryOutcome(new Error('entry_deleting'), FALLBACK)).toEqual({ message: FALLBACK, report: false });
  });
});

describe('the server’s collection-grant refusal (GOO-1020)', () => {
  it('is a refusal with the collection gate’s unknown words, kept out of Sentry', () => {
    const { message } = new CollectionGrantRequiredError('unknown');
    expect(retryOutcome(new Error('collection_grant_missing [code=P0001]'), FALLBACK)).toEqual({ message, report: false });
  });

  it('is matched whole, so a message that only mentions it is still a fault', () => {
    expect(retryOutcome(new Error('not collection_grant_missing'), FALLBACK)).toEqual({ message: FALLBACK, report: true });
  });
});
