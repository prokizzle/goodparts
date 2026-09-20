import { useEffect, useState } from 'react';
import { isOnline } from '../services/network';
import { loadExpoNetwork } from '../services/expoNetwork';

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
    const Network = loadExpoNetwork();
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
