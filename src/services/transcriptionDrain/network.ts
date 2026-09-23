import { isOnline } from '../network';
import { queueRuntime } from '../transcriptionQueueRuntime';
import { drainTranscriptions } from './drainLoop';

/**
 * expo-network resolves its native module at import-eval time, so a static import
 * takes the bundle down when the module is absent (see useNetworkStatus). Lazy-require
 * inside try/catch so a missing module degrades to "assume online" instead of wedging
 * the queue as permanently-offline.
 */
export function loadNetwork(): typeof import('expo-network') | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-network');
  } catch {
    return null;
  }
}

/**
 * Best-effort connectivity check for the background worker. Defaults to ONLINE when
 * expo-network is unavailable or the probe throws, so a missing module can never queue
 * every take offline forever (it degrades to the pre-existing fail-on-upload path).
 */
export async function isOnlineNow(): Promise<boolean> {
  const Network = loadNetwork();
  if (!Network) return true;
  try {
    return isOnline(await Network.getNetworkStateAsync());
  } catch {
    return true;
  }
}

export function registerReconnectDrain(): void {
  if (queueRuntime.reconnectSub) return; // already waiting for reconnect
  const Network = loadNetwork();
  if (!Network) return;
  if (typeof Network.addNetworkStateListener !== 'function') return;
  queueRuntime.reconnectSub = Network.addNetworkStateListener((state) => {
    if (!isOnline(state)) return;
    if (queueRuntime.reconnectSub) {
      queueRuntime.reconnectSub.remove();
      queueRuntime.reconnectSub = null;
    }
    void drainTranscriptions();
  });
}
