// Lazy loader for expo-network, shared by every caller that needs the native module.
//
// expo-network's JS module resolves its native module at import-eval time
// (`requireNativeModule('ExpoNetwork')`). If that native module isn't in the build, a
// plain `import * as Network from 'expo-network'` throws a FATAL, unhandled error at
// bundle load — taking down the whole route that imported it (GOODPARTS-IOS-P). A static
// import is hoisted and uncatchable; this guarded `require` is not, so a missing or
// omitted native module degrades to "unavailable" instead of a hard crash.

export type ExpoNetworkModule = typeof import('expo-network');

export function loadExpoNetwork(): ExpoNetworkModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-network') as ExpoNetworkModule;
  } catch {
    return null;
  }
}
