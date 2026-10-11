import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useJournalStore } from '../store/journalStore';
import { useNetworkStatus } from './useNetworkStatus';
import { USE_SUPABASE } from '../supabase/config';
import { fetchKillSwitches } from '../supabase/killSwitches';
import { beginKillSwitchRead, hydrateKillSwitches } from '../services/killSwitches';

/**
 * Keeps the kill switches (GOO-1019) current: loads the stored copy at launch, then reads the
 * server once a session exists, on every return to the foreground and when the network comes
 * back. Mounted once, in the root layout.
 *
 * Nothing is read while the device is offline: the reconnect reads instead. A newer read, this
 * hook's or the drain's recheck, supersedes an older one still in flight, so a slow answer never
 * overwrites a newer one.
 *
 * On the Firebase fallback (USE_SUPABASE false) there are no server switches and nothing is read.
 * Paywall and recording then stay on, as with nothing read; cloud voice cannot run without
 * Supabase in any case.
 */
export function useKillSwitches(): void {
  const uid = useJournalStore((state) => state.uid);
  const online = useNetworkStatus();

  // Read inside listeners and async continuations, which must see the latest values.
  const latest = useRef({ uid, online });
  latest.current = { uid, online };

  const read = useCallback(() => {
    const { uid: current, online: isOnline } = latest.current;
    if (!USE_SUPABASE || !current || !isOnline) return;
    void fetchKillSwitches(current).then(beginKillSwitchRead());
  }, []);

  useEffect(() => {
    void hydrateKillSwitches();
  }, []);

  // The first session, and every account change after it: a read needs a session.
  useEffect(() => {
    if (uid) read();
  }, [read, uid]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') read();
    });
    return () => subscription.remove();
  }, [read]);

  const wasOnline = useRef(online);
  useEffect(() => {
    const reconnected = !wasOnline.current && online;
    wasOnline.current = online;
    if (reconnected) read();
  }, [online, read]);
}
