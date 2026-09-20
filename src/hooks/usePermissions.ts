import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { AudioModule } from 'expo-audio';

export interface PermissionState {
  microphone: boolean;
}

export interface PermissionsResult {
  allGranted: boolean;
  canAskAgain: boolean;
  refresh: () => Promise<void>;
  states: PermissionState;
}

export function usePermissions(): PermissionsResult {
  const [micGranted, setMicGranted] = useState(false);

  const [canAskAgain, setCanAskAgain] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const perm = await AudioModule.getRecordingPermissionsAsync();
      setMicGranted(perm.granted);
      setCanAskAgain(perm.canAskAgain);
    } catch {
      // A failed read must not leave a stale grant enabling capture.
      setMicGranted(false);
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
    canAskAgain,
    refresh,
    states: { microphone: micGranted },
  };
}
