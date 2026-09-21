import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { AudioModule } from 'expo-audio';

export interface PermissionState {
  microphone: boolean | null;
}

export interface PermissionsResult {
  allGranted: boolean | null;
  checkFailed: boolean;
  canAskAgain: boolean;
  refresh: () => Promise<void>;
  states: PermissionState;
}

export function usePermissions(): PermissionsResult {
  const [micGranted, setMicGranted] = useState<boolean | null>(null);

  const [checkFailed, setCheckFailed] = useState(false);
  const [canAskAgain, setCanAskAgain] = useState(true);
  // GOO-531: two checks can be in flight at once — the AppState listener fires on foreground
  // while the grant handler refreshes right after requesting permission. Applying every result
  // would make the last to SETTLE win, which is not the newest answer: a slow earlier read that
  // fails can land after a fast later read that succeeded and put the user back on the error
  // card with capture disabled, despite the permission being granted. Each call claims a
  // sequence number and writes only while it is still the newest one.
  const latestCheck = useRef(0);
  const refresh = useCallback(async () => {
    const check = ++latestCheck.current;
    try {
      const perm = await AudioModule.getRecordingPermissionsAsync();
      if (check !== latestCheck.current) return;
      setMicGranted(perm.granted);
      setCanAskAgain(perm.canAskAgain);
      setCheckFailed(false);
    } catch {
      // A failed read must not leave a stale grant enabling capture — but a SUPERSEDED failed
      // read must not overwrite a newer success either, so the staleness guard comes first.
      if (check !== latestCheck.current) return;
      setMicGranted(false);
      setCheckFailed(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  return {
    allGranted: micGranted,
    checkFailed,
    canAskAgain,
    refresh,
    states: { microphone: micGranted },
  };
}
