import { fromPostgrestError } from '../../../utils/errors';
import { importRefusal } from '../importRefusal';

const refused = (message: string, code = 'P0001', details?: string) => fromPostgrestError({ message, code, details });

describe('importRefusal: the import RPC’s own codes (decision 017), not the admit manifest', () => {
  it('reads a withdrawn account as the consent refusal', () => {
    expect(importRefusal(refused('processing_withdrawn'))).toEqual({ kind: 'withdrawn', code: 'processing_withdrawn', entryIndex: null, retryable: false, report: false });
  });

  it('reads the one-import cap as already imported', () => {
    expect(importRefusal(refused('import_limit_reached'))).toMatchObject({ kind: 'already_imported', retryable: false, report: false });
  });

  it('reads a changed session as do-not-import-again', () => {
    expect(importRefusal(refused('session_mismatch', '28000'))).toMatchObject({ kind: 'account_changed', report: false });
    expect(importRefusal(refused('account_claimed', '28000'))).toMatchObject({ kind: 'account_changed' });
    expect(importRefusal(refused('not_authenticated', '28000'))).toMatchObject({ kind: 'account_changed' });
  });

  it('points at the entry a per-entry refusal names, zero-based', () => {
    for (const code of ['invalid_import_entry', 'import_entry_empty', 'import_entry_too_long', 'import_entry_too_short', 'invalid_import_occurred_at']) {
      expect(importRefusal(refused(code, '22023', 'entry 3'))).toEqual({ kind: 'entry_refused', code, entryIndex: 3, retryable: false, report: true });
    }
    expect(importRefusal(refused('import_entry_too_short', '22023'))).toMatchObject({ kind: 'entry_refused', entryIndex: null });
  });

  it('reads the size refusals together', () => {
    for (const code of ['import_payload_too_large', 'import_too_many_entries', 'import_too_large']) {
      expect(importRefusal(refused(code, '22001'))).toMatchObject({ kind: 'too_large', code, report: true });
    }
  });

  it('reads a contract mismatch as unavailable, and reports it', () => {
    for (const code of ['connector_session_revoked', 'app_not_allowed', 'import_refused_for_connector', 'invalid_import_client_key', 'invalid_import_kind', 'invalid_import_entries']) {
      expect(importRefusal(refused(code, '42501'))).toMatchObject({ kind: 'unavailable', code, retryable: false, report: true });
    }
  });

  it('reads anything else as a fault worth retrying with the same key', () => {
    expect(importRefusal(new Error('Network request failed'))).toEqual({ kind: 'failed', code: null, entryIndex: null, retryable: true, report: true });
    expect(importRefusal('offline')).toMatchObject({ kind: 'failed' });
    expect(importRefusal(null)).toMatchObject({ kind: 'failed' });
  });
});
