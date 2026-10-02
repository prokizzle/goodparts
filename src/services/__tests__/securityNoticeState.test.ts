import {
  INITIAL_SECURITY_NOTICE_STATE,
  securityNoticeCachePlan,
  securityNoticeReducer,
  type SecurityNoticeEvent,
  type SecurityNoticeState,
} from '../securityNoticeState';
import type { SecurityNotice } from '../../supabase/securityNoticeRpc';

const NOTICE: SecurityNotice = {
  id: 7,
  title: 'Important',
  body: 'Body.',
  severity: 'important',
  url: null,
  ackedAt: null,
};
const OTHER: SecurityNotice = { ...NOTICE, id: 8, title: 'Corrected' };

const showing = (overrides: Partial<SecurityNoticeState> = {}): SecurityNoticeState => ({
  ...INITIAL_SECURITY_NOTICE_STATE,
  notice: NOTICE,
  ...overrides,
});

const SETTLED: SecurityNoticeState = { ...INITIAL_SECURITY_NOTICE_STATE, settled: true };

const loaded = (result: Extract<SecurityNoticeEvent, { type: 'loaded' }>['result']): SecurityNoticeEvent => ({
  type: 'loaded',
  result,
});

describe('securityNoticeReducer: reads', () => {
  it('shows an unacknowledged notice', () => {
    expect(securityNoticeReducer(INITIAL_SECURITY_NOTICE_STATE, loaded({ ok: true, value: NOTICE }))).toEqual(
      showing({ settled: true }),
    );
  });

  it('hides when the server says it is acknowledged, or there is none', () => {
    expect(
      securityNoticeReducer(showing(), loaded({ ok: true, value: { ...NOTICE, ackedAt: '2026-10-02T13:00:00Z' } })),
    ).toEqual(SETTLED);
    expect(securityNoticeReducer(showing(), loaded({ ok: true, value: null }))).toEqual(SETTLED);
  });

  it('keeps a failed ack status when the same notice reads again, and resets it for a new one', () => {
    expect(securityNoticeReducer(showing({ ack: 'failed' }), loaded({ ok: true, value: NOTICE })).ack).toBe('failed');
    expect(securityNoticeReducer(showing({ ack: 'failed' }), loaded({ ok: true, value: OTHER }))).toEqual(
      showing({ notice: OTHER, ack: 'idle', settled: true }),
    );
  });

  it('does not bring back a notice this session already acknowledged (a read that started before the ack)', () => {
    expect(
      securityNoticeReducer({ ...INITIAL_SECURITY_NOTICE_STATE, ackedIds: [7] }, loaded({ ok: true, value: NOTICE })).notice,
    ).toBeNull();
  });

  it.each(['unavailable', 'no_session', 'session_changed', 'not_found'] as const)(
    'hides on %s: an old server or no account shows nothing',
    (failure) => {
      expect(securityNoticeReducer(showing(), loaded({ ok: false, failure }))).toEqual(INITIAL_SECURITY_NOTICE_STATE);
    },
  );

  it('keeps what is showing on a failed read, and shows nothing new', () => {
    const state = showing({ ack: 'failed' });
    expect(securityNoticeReducer(state, loaded({ ok: false, failure: 'failed' }))).toBe(state);
    expect(securityNoticeReducer(INITIAL_SECURITY_NOTICE_STATE, loaded({ ok: false, failure: 'failed' }))).toBe(
      INITIAL_SECURITY_NOTICE_STATE,
    );
  });
});

describe('securityNoticeReducer: acknowledgement', () => {
  it('marks the ack as sending', () => {
    expect(securityNoticeReducer(showing(), { type: 'ackStarted', id: 7 })).toEqual(showing({ ack: 'sending' }));
  });

  it('hides on success and remembers the id', () => {
    expect(securityNoticeReducer(showing({ ack: 'sending' }), { type: 'ackSucceeded', id: 7 })).toEqual({
      ...SETTLED,
      ackedIds: [7],
    });
  });

  it('keeps the banner, with the failure, when the ack fails', () => {
    expect(securityNoticeReducer(showing({ ack: 'sending' }), { type: 'ackFailed', id: 7, failure: 'failed' })).toEqual(
      showing({ ack: 'failed' }),
    );
  });

  it('hides and reads again when the notice is gone', () => {
    expect(securityNoticeReducer(showing({ ack: 'sending' }), { type: 'ackFailed', id: 7, failure: 'not_found' })).toEqual({
      ...SETTLED,
      refetch: 1,
    });
  });

  it('reads again, keeping the banner, when the session moved', () => {
    expect(
      securityNoticeReducer(showing({ ack: 'sending' }), { type: 'ackFailed', id: 7, failure: 'session_changed' }),
    ).toEqual(showing({ ack: 'idle', refetch: 1 }));
  });

  it.each(['unavailable', 'no_session'] as const)('hides on %s, so nobody is stuck behind it', (failure) => {
    expect(securityNoticeReducer(showing({ ack: 'sending' }), { type: 'ackFailed', id: 7, failure })).toEqual(
      INITIAL_SECURITY_NOTICE_STATE,
    );
  });

  it('ignores ack events for a notice no longer on screen, but still counts a success as read', () => {
    const state = showing({ notice: OTHER });
    expect(securityNoticeReducer(state, { type: 'ackStarted', id: 7 })).toBe(state);
    expect(securityNoticeReducer(state, { type: 'ackFailed', id: 7, failure: 'failed' })).toBe(state);
    expect(securityNoticeReducer(state, { type: 'ackSucceeded', id: 7 })).toEqual({ ...state, ackedIds: [7] });
  });
});

describe('securityNoticeReducer: account change', () => {
  it('forgets everything about the previous account but keeps both counters', () => {
    expect(
      securityNoticeReducer(showing({ ack: 'failed', ackedIds: [3], refetch: 2, settled: true, retryAck: 4 }), {
        type: 'uidChanged',
      }),
    ).toEqual({ ...INITIAL_SECURITY_NOTICE_STATE, refetch: 2, retryAck: 4 });
  });
});

describe('securityNoticeReducer: the copy stored across restarts', () => {
  const restored = (pendingAck: boolean): SecurityNoticeEvent => ({ type: 'restored', stored: { notice: NOTICE, pendingAck } });

  it('shows the stored notice before the server has answered', () => {
    expect(securityNoticeReducer(INITIAL_SECURITY_NOTICE_STATE, restored(false))).toEqual(showing());
  });

  it('shows a pending ack as failed, and asks for it to be sent again', () => {
    expect(securityNoticeReducer(INITIAL_SECURITY_NOTICE_STATE, restored(true))).toEqual(
      showing({ ack: 'failed', retryAck: 1 }),
    );
  });

  it('never stands in once the server has answered, over another banner, or for a notice already acknowledged', () => {
    for (const state of [SETTLED, showing({ notice: OTHER }), { ...INITIAL_SECURITY_NOTICE_STATE, ackedIds: [7] }]) {
      expect(securityNoticeReducer(state, restored(true))).toBe(state);
    }
  });

  it('keeps an ack owed for the notice the server already put up, unless one is already under way', () => {
    const shown = showing({ settled: true });
    expect(securityNoticeReducer(shown, restored(true))).toEqual(showing({ settled: true, ack: 'failed', retryAck: 1 }));
    expect(securityNoticeReducer(shown, restored(false))).toBe(shown);
    const sending = showing({ settled: true, ack: 'sending' });
    expect(securityNoticeReducer(sending, restored(true))).toBe(sending);
  });

  it('lets the server’s answer replace it, keeping a pending ack for the same notice', () => {
    const state = securityNoticeReducer(INITIAL_SECURITY_NOTICE_STATE, restored(true));
    expect(securityNoticeReducer(state, loaded({ ok: true, value: NOTICE }))).toEqual({ ...state, settled: true });
    expect(securityNoticeReducer(state, loaded({ ok: true, value: null }))).toEqual({ ...SETTLED, retryAck: 1 });
  });
});

describe('securityNoticeCachePlan', () => {
  it('saves a notice on screen, owing an ack unless it is idle', () => {
    expect(securityNoticeCachePlan(showing())).toEqual({ kind: 'save', stored: { notice: NOTICE, pendingAck: false } });
    for (const ack of ['sending', 'failed'] as const) {
      expect(securityNoticeCachePlan(showing({ ack }))).toEqual({ kind: 'save', stored: { notice: NOTICE, pendingAck: true } });
    }
  });

  it('clears when the server said there is nothing to show', () => {
    expect(securityNoticeCachePlan(SETTLED)).toEqual({ kind: 'clear' });
  });

  it('leaves the stored copy alone before anything has answered', () => {
    expect(securityNoticeCachePlan(INITIAL_SECURITY_NOTICE_STATE)).toEqual({ kind: 'keep' });
  });
});
