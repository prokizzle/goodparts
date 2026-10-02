/**
 * What the in-app security notice banner shows (GOO-913), as a pure reducer.
 *
 * The banner cannot be dismissed: it goes away only when the server has recorded that this
 * account read the notice, when the operator retires it, or when there is no server to ask (an
 * old database or no account), which shows nothing rather than an error. A failed read never
 * takes down a banner already showing, and never puts one up.
 *
 * The notice and a pending acknowledgement outlive a restart (securityNoticeCache): a launch with
 * no network shows the last notice this account had not acknowledged, and retries the pending
 * acknowledgement once it can. The server's answer always wins over that copy.
 */
import type { SecurityNotice, SecurityNoticeFailure, SecurityNoticeResult } from '../supabase/securityNoticeRpc';

export type SecurityNoticeAckStatus = 'idle' | 'sending' | 'failed';

export interface SecurityNoticeState {
  /** The unacknowledged notice on screen, or null. */
  notice: SecurityNotice | null;
  ack: SecurityNoticeAckStatus;
  /**
   * Notices this account acknowledged in this session, so a read that started before the ack
   * landed cannot bring the banner back.
   */
  ackedIds: readonly number[];
  /** Bumped when the reducer wants a fresh read; the hook reads again on every change. */
  refetch: number;
  /**
   * The server has answered for this account since launch (a read, or an ack it recorded or
   * refused as unknown). Until then the stored copy may stand in, and is never cleared.
   */
  settled: boolean;
  /** Bumped when a restored acknowledgement is still pending; the hook sends it again. */
  retryAck: number;
}

/** What survives a restart: the notice this account has not acknowledged, and whether an ack is owed. */
export interface StoredSecurityNotice {
  notice: SecurityNotice;
  pendingAck: boolean;
}

export type SecurityNoticeEvent =
  | { type: 'loaded'; result: SecurityNoticeResult<SecurityNotice | null> }
  | { type: 'ackStarted'; id: number }
  | { type: 'ackSucceeded'; id: number }
  | { type: 'ackFailed'; id: number; failure: SecurityNoticeFailure }
  | { type: 'restored'; stored: StoredSecurityNotice }
  | { type: 'uidChanged' };

export const INITIAL_SECURITY_NOTICE_STATE: SecurityNoticeState = {
  notice: null,
  ack: 'idle',
  ackedIds: [],
  refetch: 0,
  settled: false,
  retryAck: 0,
};

function hidden(state: SecurityNoticeState): SecurityNoticeState {
  return { ...state, notice: null, ack: 'idle' };
}

function onLoaded(state: SecurityNoticeState, result: SecurityNoticeResult<SecurityNotice | null>): SecurityNoticeState {
  if (!result.ok) {
    // The network or an unreadable answer: keep what is showing, put nothing new up.
    return result.failure === 'failed' ? state : hidden(state);
  }
  const notice = result.value;
  if (!notice || notice.ackedAt !== null || state.ackedIds.includes(notice.id)) {
    return { ...hidden(state), settled: true };
  }
  // The same notice keeps its ack status (a failed ack stays failed until it is retried).
  const ack = state.notice?.id === notice.id ? state.ack : 'idle';
  return { ...state, notice, ack, settled: true };
}

/**
 * The stored copy stands in only until the server has answered. When the server's read came
 * first with the same notice, an acknowledgement owed from before the restart is still owed.
 */
function onRestored(state: SecurityNoticeState, stored: StoredSecurityNotice): SecurityNoticeState {
  const { notice, pendingAck } = stored;
  if (state.ackedIds.includes(notice.id)) return state;
  if (state.notice) {
    if (!pendingAck || state.notice.id !== notice.id || state.ack !== 'idle') return state;
    return { ...state, ack: 'failed', retryAck: state.retryAck + 1 };
  }
  if (state.settled) return state;
  if (!pendingAck) return { ...state, notice, ack: 'idle' };
  return { ...state, notice, ack: 'failed', retryAck: state.retryAck + 1 };
}

function onAckFailed(state: SecurityNoticeState, failure: SecurityNoticeFailure): SecurityNoticeState {
  switch (failure) {
    case 'failed':
      return { ...state, ack: 'failed' };
    case 'not_found':
      return { ...hidden(state), refetch: state.refetch + 1, settled: true };
    case 'session_changed':
      return { ...state, ack: 'idle', refetch: state.refetch + 1 };
    case 'unavailable':
    case 'no_session':
      // Never leave someone stuck behind a banner they cannot clear; the I/O layer reports it.
      return hidden(state);
  }
}

export function securityNoticeReducer(state: SecurityNoticeState, event: SecurityNoticeEvent): SecurityNoticeState {
  if (event.type === 'loaded') return onLoaded(state, event.result);
  if (event.type === 'restored') return onRestored(state, event.stored);
  if (event.type === 'uidChanged') {
    // The counters only ever go up, so an effect keyed on one never misses or repeats a request.
    return { ...INITIAL_SECURITY_NOTICE_STATE, refetch: state.refetch, retryAck: state.retryAck };
  }
  if (state.notice?.id !== event.id) {
    // An ack for a notice no longer on screen still counts as read.
    return event.type === 'ackSucceeded' ? { ...state, ackedIds: [...state.ackedIds, event.id] } : state;
  }
  switch (event.type) {
    case 'ackStarted':
      return { ...state, ack: 'sending' };
    case 'ackSucceeded':
      return { ...hidden(state), ackedIds: [...state.ackedIds, event.id], settled: true };
    case 'ackFailed':
      return onAckFailed(state, event.failure);
  }
}

/** What to do with the stored copy after a change: keep a notice (and an owed ack), clear it, or leave it. */
export type SecurityNoticeCachePlan =
  | { kind: 'save'; stored: StoredSecurityNotice }
  | { kind: 'clear' }
  | { kind: 'keep' };

export function securityNoticeCachePlan(state: SecurityNoticeState): SecurityNoticeCachePlan {
  // 'sending' counts as owed: an app killed mid-send retries, and the server's ack is idempotent.
  if (state.notice) return { kind: 'save', stored: { notice: state.notice, pendingAck: state.ack !== 'idle' } };
  // Nothing on screen because the server said so: acknowledged, retired, or there is none.
  if (state.settled) return { kind: 'clear' };
  // Nothing on screen because nothing has answered yet (launch, offline, no account): leave it.
  return { kind: 'keep' };
}
