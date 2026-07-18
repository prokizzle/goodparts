import { useEffect, useState } from 'react';
import { isOnline } from '../services/network';

/**
 * expo-network's JS module resolves its native module at import-eval time
 * (`requireNativeModule('ExpoNetwork')`). If that native module isn't in the build,
 * a plain `import * as Network from 'expo-network'` throws a FATAL, unhandled error
 * at bundle load — taking down the entire journal route (GOODPARTS-IOS-P). A static
 * import is hoisted and uncatchable; a lazy `require` inside try/catch is not, so a
 * missing/omitted native module degrades to "assume online" instead of a hard crash.
 */
function loadNetwork(): typeof import('expo-network') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-network');
  } catch {
    return null;
  }
}

/**
 * Live online/offline state from expo-network. The pure state→boolean mapping
 * lives in services/network (unit-covered); this hook only wires the native
 * listener, so it's excluded from coverage like the other native-facing hooks.
 * Defaults to online so the UI never starts in a false-offline state — and stays
 * online if the native module is unavailable.
 */
export function useNetworkStatus(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const Network = loadNetwork();
    if (!Network) return; // native module unavailable — stay optimistically online
    let active = true;
    Network.getNetworkStateAsync()
      .then((state) => {
        if (active) setOnline(isOnline(state));
      })
      .catch(() => {});
    const subscription = Network.addNetworkStateListener((state) => {
      if (active) setOnline(isOnline(state));
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);
  return online;
}
