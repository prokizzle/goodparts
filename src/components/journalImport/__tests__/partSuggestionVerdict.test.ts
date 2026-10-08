import { CollectionGrantRequiredError } from '../../../services/collectionGrant';
import { fromPostgrestError } from '../../../utils/errors';
import { partSuggestionVerdictError } from '../partSuggestionVerdict';

const refused = (message: string) => fromPostgrestError({ message, code: 'P0001' });

describe('partSuggestionVerdictError', () => {
  it('reads a refused name as a name problem', () => {
    expect(partSuggestionVerdictError(refused('empty_part_name'))).toBe('name');
    expect(partSuggestionVerdictError(refused('invalid_part_name'))).toBe('name');
  });

  it('reads a suggestion that is gone or already settled as stale: refresh, no error', () => {
    expect(partSuggestionVerdictError(refused('suggestion_not_open'))).toBe('stale');
    expect(partSuggestionVerdictError(refused('suggestion_not_found'))).toBe('stale');
  });

  it('reads a suggestion whose imported writing was all deleted as one that can never be kept', () => {
    expect(partSuggestionVerdictError(fromPostgrestError({ message: 'suggestion_evidence_missing', code: 'P0002' }))).toBe(
      'evidence_gone',
    );
  });

  it('reads a keep the collection grant refused on the phone as a grant refusal, a missing grant apart (GOO-918)', () => {
    expect(partSuggestionVerdictError(new CollectionGrantRequiredError('missing'))).toBe('grant_missing');
    expect(partSuggestionVerdictError(new CollectionGrantRequiredError('unknown'))).toBe('grant');
  });

  it('reads a withdrawal, and anything else as a fault', () => {
    expect(partSuggestionVerdictError(refused('processing_withdrawn'))).toBe('withdrawn');
    expect(partSuggestionVerdictError(new Error('Network request failed'))).toBe('failed');
    expect(partSuggestionVerdictError(undefined)).toBe('failed');
  });
});
