import { useCallback, useEffect, useReducer, useRef } from 'react';
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import { isSecurityNoticePush } from '../services/notificationConstants';
import { useJournalStore } from '../store/journalStore';
import { useNetworkStatus } from './useNetworkStatus';
import { acknowledgeSecurityNotice, fetchCurrentSecurityNotice } from '../supabase/securityNotices';
import { createAttemptFence } from '../services/attemptFence';
import {
  clearStoredSecurityNotice,
  readStoredSecurityNotice,
  saveStoredSecurityNotice,
} from '../services/securityNoticeCache';
import {
  INITIAL_SECURITY_NOTICE_STATE,
  securityNoticeCachePlan,
  securityNoticeReducer,
  type SecurityNoticeAckStatus,
} from '../services/securityNoticeState';
import type { SecurityNotice } from '../supabase/securityNoticeRpc';

export interface SecurityNoticeView {
  notice: SecurityNotice | null;
  ack: SecurityNoticeAckStatus;
  acknowledge: () => void;
}

/**
 * The in-app security notice (GOO-913): reads the live notice on launch, on every account change,
 * on every return to the foreground, when the network comes back and when the notice push arrives
 * or is tapped with the app open (GOO-920), and records the account's
 * acknowledgement. A failed acknowledgement is retried on the next foreground or reconnect.
 *
 * Nothing is read while the device is offline: the reconnect reads instead. The notice on screen,
 * and an acknowledgement still owed, are kept on the device (securityNoticeCache), so a launch
 * with no network still shows the banner and an ack tapped offline is still sent after a restart.
 */
export function useSecurityNotice(): SecurityNoticeView {
  const uid = useJournalStore((state) => state.uid);
  const online = useNetworkStatus();
  const [state, dispatch] = useReducer(securityNoticeReducer, INITIAL_SECURITY_NOTICE_STATE);
  const fence = useRef(createAttemptFence()).current;

  // Read inside listeners and async continuations, which must see the latest values.
  const latest = useRef({ uid, online, state });
  latest.current = { uid, online, state };

  const load = useCallback(() => {
    const { uid: current, online: isOnline } = latest.current;
    if (!current || !isOnline) return;
    const attempt = fence.begin();
    void fetchCurrentSecurityNotice(current).then((result) => {
      // A newer read, or an account change, supersedes this one.
      if (fence.isCurrent(attempt) && latest.current.uid === current) dispatch({ type: 'loaded', result });
    });
  }, [fence]);

  const acknowledge = useCallback(() => {
    const { uid: current, online: isOnline, state: now } = latest.current;
    const notice = now.notice;
    if (!current || !notice || now.ack === 'sending') return;
    dispatch({ type: 'ackStarted', id: notice.id });
    if (!isOnline) {
      // Nothing to send it over; kept, and retried when the network comes back.
      dispatch({ type: 'ackFailed', id: notice.id, failure: 'failed' });
      return;
    }
    void acknowledgeSecurityNotice(notice.id, current).then((result) => {
      if (latest.current.uid !== current) return;
      dispatch(result.ok ? { type: 'ackSucceeded', id: notice.id } : { type: 'ackFailed', id: notice.id, failure: result.failure });
    });
  }, []);

  const resume = useCallback(() => {
    load();
    if (latest.current.state.ack === 'failed') acknowledge();
  }, [acknowledge, load]);

  // Launch, and every account change: what one account acknowledged says nothing about the next.
  useEffect(() => {
    dispatch({ type: 'uidChanged' });
    fence.abandon();
    load();
    if (!uid) return;
    void readStoredSecurityNotice(uid).then((stored) => {
      if (stored && latest.current.uid === uid) dispatch({ type: 'restored', stored });
    });
  }, [fence, load, uid]);

  // Keep the device's copy in step with the banner. Keyed on the state alone, never on the uid:
  // the render that sees a new uid still holds the old account's state, until uidChanged resets it.
  useEffect(() => {
    const current = latest.current.uid;
    if (!current) return;
    const plan = securityNoticeCachePlan(latest.current.state);
    if (plan.kind === 'save') void saveStoredSecurityNotice(current, plan.stored);
    if (plan.kind === 'clear') void clearStoredSecurityNotice();
  }, [state.notice, state.ack, state.settled]);

  // A read the reducer asked for (an ack that found the notice gone, or the session moved).
  useEffect(() => {
    if (state.refetch > 0) load();
  }, [load, state.refetch]);

  // An ack owed from before a restart: sent now when there is a network, else on reconnect.
  useEffect(() => {
    if (state.retryAck > 0 && latest.current.online) acknowledge();
  }, [acknowledge, state.retryAck]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') resume();
    });
    return () => subscription.remove();
  }, [resume]);

  // The notice push (GOO-920) arriving, or tapped, while the app is already active: no return to
  // the foreground follows, so it reads the notice itself. It never routes anywhere.
  useEffect(() => {
    const received = Notifications.addNotificationReceivedListener((notification) => {
      if (isSecurityNoticePush(notification.request.content.data)) resume();
    });
    const tapped = Notifications.addNotificationResponseReceivedListener((response) => {
      if (isSecurityNoticePush(response.notification.request.content.data)) resume();
    });
    return () => {
      received.remove();
      tapped.remove();
    };
  }, [resume]);

  const wasOnline = useRef(online);
  useEffect(() => {
    const reconnected = !wasOnline.current && online;
    wasOnline.current = online;
    if (reconnected) resume();
  }, [online, resume]);

  return { notice: state.notice, ack: state.ack, acknowledge };
}
