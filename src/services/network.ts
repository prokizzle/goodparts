// Pure network-state mapping, split from the native listener hook so it's
// unit-testable and covered (useNetworkStatus, which calls expo-network, is not).

export interface NetworkStateLike {
  type?: string;
  isConnected?: boolean | null;
  isInternetReachable?: boolean | null;
}

/**
 * True unless the device is explicitly disconnected or the internet is known to
 * be unreachable. Unknown (null/undefined) fields are treated as online so a
 * transient "reachability unknown" reading can't wrongly flip the UI to offline.
 */
export function isOnline(state: NetworkStateLike): boolean {
  return state.isConnected !== false && state.isInternetReachable !== false;
}
