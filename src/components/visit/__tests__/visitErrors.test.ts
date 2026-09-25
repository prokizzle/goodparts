import {
  visitSaveCanRetry,
  visitSaveRefusal,
  visitSaveShouldReport,
  visitServerCode,
  type VisitSaveRefusal,
} from '../visitErrors';
import { fromPostgrestError } from '../../../utils/errors';
import { NoSupabaseSessionError } from '../../../supabase/sessionRead';

// GOO-609: what a failed create_visit means for the Visit. The payload is frozen once sent, so a
// refusal that would fail again on the same payload must not offer a retry.

const server = (message: string, code: string) => fromPostgrestError({ message, code });

describe('visitServerCode', () => {
  it('is the server message without the diagnostics fromPostgrestError appends', () => {
    expect(visitServerCode(server('invalid_visit_times', '22023'))).toBe('invalid_visit_times');
    expect(visitServerCode(new Error('part_not_found'))).toBe('part_not_found');
    expect(visitServerCode('account_claimed [code=28000]')).toBe('account_claimed');
  });

  it.each([undefined, null, 3, { message: 'part_not_found' }])('has no code for %p', (value) => {
    expect(visitServerCode(value)).toBeNull();
  });
});

describe('visitSaveRefusal', () => {
  it.each<[string, unknown, VisitSaveRefusal]>([
    ['a withdrawal of processing', server('processing_withdrawn', 'P0001'), 'withdrawn'],
    ['a session for another account', server('session_mismatch', '28000'), 'account_changed'],
    ['a claimed anonymous account', server('account_claimed', '28000'), 'account_changed'],
    ['no signed-in user', server('not_authenticated', '28000'), 'account_changed'],
    ['no session at all', new NoSupabaseSessionError(), 'account_changed'],
    ['a merged or deleted part', server('part_not_found', 'P0002'), 'part_gone'],
    ['a clock out of range', server('invalid_visit_times', '22023'), 'clock'],
    ['an unknown kind', server('invalid_visit_kind', '22023'), 'rejected'],
    ['an unknown prompt', server('invalid_visit_prompt', '22023'), 'rejected'],
    ['an unknown stance', server('invalid_visit_stance', '22023'), 'rejected'],
    ['a label on a part Visit', server('invalid_visit_shape', '22023'), 'rejected'],
    ['a field over its limit', server('visit_field_too_long', '22001'), 'rejected'],
    ['a network failure', new TypeError('Network request failed'), 'retry'],
    ['an unexpected response', new Error('create_visit returned an unexpected response'), 'retry'],
    ['a thrown string', 'socket hang up', 'retry'],
    ['nothing', undefined, 'retry'],
  ])('maps %s', (_label, error, refusal) => {
    expect(visitSaveRefusal(error)).toBe(refusal);
  });

  // create_visit checks withdrawal before it looks the key up, so a retry after a withdrawal is
  // refused even if the first attempt landed. It must read as the withdrawal, not a fault.
  it('reads the withdrawal marker wherever the message carries it, ahead of any code', () => {
    expect(visitSaveRefusal('processing_withdrawn')).toBe('withdrawn');
    expect(visitSaveRefusal(fromPostgrestError({
      message: 'part_not_found',
      code: 'P0002',
      details: 'processing_withdrawn',
    }))).toBe('withdrawn');
  });

  it('reads a session for another account as a changed account, not a fault', () => {
    expect(visitSaveRefusal({ message: 'session_mismatch' })).toBe('account_changed');
  });

  it('matches a code exactly, not as a prefix', () => {
    expect(visitSaveRefusal(server('part_not_found_elsewhere', 'P0002'))).toBe('retry');
    expect(visitSaveRefusal(server('invalid_visit_times_v2', '22023'))).toBe('retry');
  });
});

describe('what a refusal allows', () => {
  const ALL: VisitSaveRefusal[] = ['withdrawn', 'account_changed', 'part_gone', 'clock', 'rejected', 'retry'];

  // A clock refusal retries with new times; a fault retries the same payload. Anything else would
  // fail again on the frozen payload.
  it('offers a retry only for a fault or the clock', () => {
    expect(ALL.filter(visitSaveCanRetry)).toEqual(['clock', 'retry']);
  });

  // A refusal the app should never cause (a stance or prompt the server does not know) is a bug
  // worth hearing about, as is a fault. The account and consent refusals are the user's state.
  it('reports only a fault or a refusal the app should never cause', () => {
    expect(ALL.filter(visitSaveShouldReport)).toEqual(['rejected', 'retry']);
  });
});
