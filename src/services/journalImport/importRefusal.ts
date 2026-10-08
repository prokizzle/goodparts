// What an `import_entries` refusal means for the person (decision 017: "map the RPC's refusal
// codes in the app; they are not in the admit-rejection manifest"). The codes are the migration
// header's (20260926000004) plus the two later first declarations (connector and app scope).

import { isProcessingWithdrawnRefusal } from '../consentGate';
import { withoutPostgrestDetail } from '../../utils/errors';

export type ImportRefusalKind =
  /** Processing is withdrawn for this account. */
  | 'withdrawn'
  /** The account already has its one import. */
  | 'already_imported'
  /** The session is not the one the import started under: never import again (017). */
  | 'account_changed'
  /** One entry was refused; `entryIndex` names it when the server did. */
  | 'entry_refused'
  | 'too_large'
  /** This build and the server disagree; nothing the person can change. */
  | 'unavailable'
  /** A fault, most likely the network: retry with the same client key. */
  | 'failed';

export interface ImportRefusal {
  readonly kind: ImportRefusalKind;
  readonly code: string | null;
  /** Zero-based, from the refusal's `DETAIL 'entry N'`. */
  readonly entryIndex: number | null;
  readonly retryable: boolean;
  /** Worth a Sentry report: a policy working as designed is not. */
  readonly report: boolean;
}

const KIND_BY_CODE: Readonly<Record<string, ImportRefusalKind>> = {
  processing_withdrawn: 'withdrawn',
  import_limit_reached: 'already_imported',
  session_mismatch: 'account_changed',
  account_claimed: 'account_changed',
  not_authenticated: 'account_changed',
  invalid_import_entry: 'entry_refused',
  import_entry_empty: 'entry_refused',
  import_entry_too_long: 'entry_refused',
  import_entry_too_short: 'entry_refused',
  invalid_import_occurred_at: 'entry_refused',
  import_payload_too_large: 'too_large',
  import_too_many_entries: 'too_large',
  import_too_large: 'too_large',
  connector_session_revoked: 'unavailable',
  app_not_allowed: 'unavailable',
  import_refused_for_connector: 'unavailable',
  invalid_import_client_key: 'unavailable',
  invalid_import_kind: 'unavailable',
  invalid_import_entries: 'unavailable',
};

const NOT_REPORTED: ReadonlySet<ImportRefusalKind> = new Set(['withdrawn', 'already_imported', 'account_changed']);

function messageOf(value: unknown): string {
  return value instanceof Error ? value.message : typeof value === 'string' ? value : '';
}

export function importRefusal(error: unknown): ImportRefusal {
  const message = messageOf(error);
  const code = isProcessingWithdrawnRefusal(error) ? 'processing_withdrawn' : withoutPostgrestDetail(message);
  const kind = Object.hasOwn(KIND_BY_CODE, code) ? KIND_BY_CODE[code] : 'failed';
  const entry = kind === 'entry_refused' ? /details=entry (\d+)/.exec(message) : null;
  return {
    kind,
    code: kind === 'failed' ? null : code,
    entryIndex: entry ? Number(entry[1]) : null,
    retryable: kind === 'failed',
    report: !NOT_REPORTED.has(kind),
  };
}
