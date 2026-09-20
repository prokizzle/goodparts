describe('loadExpoNetwork', () => {
  afterEach(() => {
    jest.resetModules();
    jest.dontMock('expo-network');
  });

  it('returns the module when the native module resolves', () => {
    jest.doMock('expo-network', () => ({ addNetworkStateListener: jest.fn() }));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { loadExpoNetwork } = require('../expoNetwork');
    expect(loadExpoNetwork()).not.toBeNull();
  });

  it('returns null when module evaluation throws', () => {
    jest.doMock('expo-network', () => {
      throw new Error('ExpoNetwork native module is missing');
    });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { loadExpoNetwork } = require('../expoNetwork');
    expect(loadExpoNetwork()).toBeNull();
  });
});
