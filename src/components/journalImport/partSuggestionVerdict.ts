/**
 * What a refused keep or let-go on a part suggestion means (decision 020's RPC codes). A
 * suggestion that is gone or already settled is not an error: the list is refreshed. One whose
 * imported writing has all been deleted (`suggestion_evidence_missing`) can never be kept, so it
 * is said as that, not as a fault worth retrying or reporting. A keep the collection grant
 * refused on the phone (GOO-918) never reached the server, and is said as that: a missing grant
 * (`grant_missing`) only the person can change, so it is told apart from one that could not be
 * checked (`grant`), which trying again can fix.
 */
import { isCollectionGrantRequired } from '../../services/collectionGrant';
import { isProcessingWithdrawnRefusal } from '../../services/consentGate';
import { withoutPostgrestDetail } from '../../utils/errors';

export type PartSuggestionVerdictError = 'name' | 'stale' | 'evidence_gone' | 'withdrawn' | 'grant' | 'grant_missing' | 'failed';

const BY_CODE: Readonly<Record<string, PartSuggestionVerdictError>> = {
  empty_part_name: 'name',
  invalid_part_name: 'name',
  suggestion_not_open: 'stale',
  suggestion_not_found: 'stale',
  suggestion_evidence_missing: 'evidence_gone',
};

export function partSuggestionVerdictError(error: unknown): PartSuggestionVerdictError {
  if (isCollectionGrantRequired(error)) return error.status === 'missing' ? 'grant_missing' : 'grant';
  if (isProcessingWithdrawnRefusal(error)) return 'withdrawn';
  const code = error instanceof Error ? withoutPostgrestDetail(error.message) : '';
  return BY_CODE[code] ?? 'failed';
}
