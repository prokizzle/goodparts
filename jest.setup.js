// Runs after jest-expo's own setup (Jest appends a project's setupFiles to its preset's).
//
// jest-expo 58 mocks `react-native/asset-registry`. React Native 0.88's `AssetRegistry`
// export loads a different module, src/private/assets/AssetRegistry, and expo-asset 58
// imports `AssetRegistry` from 'react-native'. So the real, empty registry answered, and
// every icon's font load failed with 'Module "1" is missing from the asset registry'.
// Point the private module at jest-expo's mock so both paths agree.
jest.mock('react-native/src/private/assets/AssetRegistry', () => ({
  AssetRegistry: jest.requireMock('react-native/asset-registry'),
}));

// expo-crypto is a native module, and importing it loads expo-constants, which suites that mock
// react-native wholesale cannot satisfy. A deterministic stand-in: one raw nonce, and a
// recognisable "hash" of it, so a test can tell which of the two reached each call (GOO-1000).
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  randomUUID: jest.fn(() => 'test-nonce'),
  digestStringAsync: jest.fn(async (_algorithm, value) => `sha256:${value}`),
}));
