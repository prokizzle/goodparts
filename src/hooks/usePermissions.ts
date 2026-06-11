// Why this hook is excluded from coverage (see `package.json`
// `collectCoverageFrom` list): it composes `useState` + native-touching
// APIs (`AudioModule.getRecordingPermissionsAsync`) + AppState side
// effects. Testing it would require @testing-library/react-native, which
// we removed intentionally. The hook is thin glue — all conditional logic
// lives in the component that consumes it.
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { AudioModule } from 'expo-audio';

export interface PermissionState {
  microphone: boolean;
}

export interface PermissionsResult {
  allGranted: boolean;
  states: PermissionState;
}

export function usePermissions(): PermissionsResult {
  const [micGranted, setMicGranted] = useState(false);

  const check = () => {
    AudioModule.getRecordingPermissionsAsync().then((perm) => {
      setMicGranted(perm.granted);
    });
  };

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
  }, []);

  return {
    allGranted: micGranted,
    states: { microphone: micGranted },
  };
}
