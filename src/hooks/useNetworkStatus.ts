import { useEffect, useState } from 'react';
import * as Network from 'expo-network';
import { isOnline } from '../services/network';

/**
 * Live online/offline state from expo-network. The pure state→boolean mapping
 * lives in services/network (unit-covered); this hook only wires the native
 * listener, so it's excluded from coverage like the other native-facing hooks.
 * Defaults to online so the UI never starts in a false-offline state.
 */
export function useNetworkStatus(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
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
