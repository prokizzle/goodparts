/**
 * The native Apple and Google sheets as tokens (GOO-550). The native modules are mocked; the
 * Google failure classifier runs for real. The client ids are read when the module loads, so
 * each test loads a fresh copy after setting them.
 */
const mockAppleSignIn = jest.fn();
const mockGoogle = {
  configure: jest.fn(),
  hasPlayServices: jest.fn(),
  signIn: jest.fn(),
  getTokens: jest.fn(),
};
const mockCapture = jest.fn();
const mockPlatform = { OS: 'ios' };

jest.mock('react-native', () => ({ Platform: mockPlatform }));
jest.mock('expo-apple-authentication', () => ({
  signInAsync: (...args: unknown[]) => mockAppleSignIn(...args),
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
}));
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: mockGoogle,
  isSuccessResponse: (r: { type?: string }) => r?.type === 'success',
  statusCodes: {
    SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
    IN_PROGRESS: 'IN_PROGRESS',
    PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
  },
}));
jest.mock('@sentry/react-native', () => ({ captureException: (...a: unknown[]) => mockCapture(...a) }));

type Tokens = typeof import('../nativeIdentityTokens');

function load(env: { web?: string; ios?: string } = { web: 'web-id', ios: 'ios-id' }): Tokens {
  if (env.web === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  else process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID = env.web;
  if (env.ios === undefined) delete process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  else process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID = env.ios;
  let mod!: Tokens;
  jest.isolateModules(() => {
    mod = require('../nativeIdentityTokens');
  });
  return mod;
}

const googleSuccess = (over: { idToken?: string | null; name?: string | null } = {}) => ({
  type: 'success',
  data: {
    idToken: over.idToken === undefined ? 'g-id' : over.idToken,
    user: { name: over.name === undefined ? 'Nick P' : over.name },
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  mockPlatform.OS = 'ios';
  mockGoogle.hasPlayServices.mockResolvedValue(true);
  mockGoogle.signIn.mockResolvedValue(googleSuccess());
  mockGoogle.getTokens.mockResolvedValue({ accessToken: 'g-access' });
});

describe('appleToken', () => {
  it('returns the identity token and the name Apple sends on first authorization', async () => {
    mockAppleSignIn.mockResolvedValue({ identityToken: 'a-id', fullName: { givenName: 'Nick', familyName: 'P' } });
    await expect(load().appleToken()).resolves.toEqual({ token: 'a-id', nonce: 'test-nonce', fullName: 'Nick P' });
    expect(mockAppleSignIn).toHaveBeenCalledWith({ requestedScopes: [0, 1], nonce: 'sha256:test-nonce' });
  });

  it('sends Apple the SHA-256 of a fresh nonce and hands back the raw one (GOO-1000)', async () => {
    const Crypto = jest.requireMock('expo-crypto');
    Crypto.randomUUID.mockReturnValueOnce('nonce-a').mockReturnValueOnce('nonce-b');
    mockAppleSignIn.mockResolvedValue({ identityToken: 'a-id', fullName: null });
    const mod = load();
    await expect(mod.appleToken()).resolves.toMatchObject({ nonce: 'nonce-a' });
    await expect(mod.appleToken()).resolves.toMatchObject({ nonce: 'nonce-b' });
    expect(Crypto.digestStringAsync).toHaveBeenCalledWith('SHA-256', 'nonce-a');
    expect(mockAppleSignIn.mock.calls.map(([options]) => options.nonce)).toEqual(['sha256:nonce-a', 'sha256:nonce-b']);
  });

  it('has no name on later authorizations', async () => {
    mockAppleSignIn.mockResolvedValue({ identityToken: 'a-id', fullName: null });
    await expect(load().appleToken()).resolves.toEqual({ token: 'a-id', nonce: 'test-nonce', fullName: null });
  });

  it('turns a dismissed sheet into a cancellation', async () => {
    const mod = load();
    mockAppleSignIn.mockRejectedValue({ code: 'ERR_REQUEST_CANCELED' });
    await expect(mod.appleToken()).rejects.toBeInstanceOf(mod.AuthCancelledError);
  });

  it.each([[new Error('keychain')], [null], ['string failure']])('passes any other failure through: %p', async (failure) => {
    mockAppleSignIn.mockRejectedValue(failure);
    await expect(load().appleToken()).rejects.toBe(failure);
  });

  it('refuses a credential with no identity token', async () => {
    mockAppleSignIn.mockResolvedValue({ identityToken: null, fullName: null });
    await expect(load().appleToken()).rejects.toThrow('Apple sign-in returned no identity token');
  });
});

describe('googleToken', () => {
  it('configures once, then returns the id token, access token and name', async () => {
    const mod = load();
    await expect(mod.googleToken()).resolves.toEqual({ token: 'g-id', accessToken: 'g-access', fullName: 'Nick P' });
    await mod.googleToken();
    expect(mockGoogle.configure).toHaveBeenCalledTimes(1);
    expect(mockGoogle.configure).toHaveBeenCalledWith({ webClientId: 'web-id', iosClientId: 'ios-id' });
    expect(mockGoogle.hasPlayServices).toHaveBeenCalledWith({ showPlayServicesUpdateDialog: false });
  });

  it('fails fast without a web client id', async () => {
    await expect(load({ ios: 'ios-id' }).googleToken()).rejects.toThrow('EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID');
    expect(mockGoogle.configure).not.toHaveBeenCalled();
  });

  it('needs the iOS client id on iOS only', async () => {
    await expect(load({ web: 'web-id' }).googleToken()).rejects.toThrow('EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID');
    mockPlatform.OS = 'android';
    await expect(load({ web: 'web-id' }).googleToken()).resolves.toMatchObject({ token: 'g-id' });
  });

  it('goes on without an access token when reading one fails', async () => {
    mockGoogle.getTokens.mockRejectedValue(new Error('no tokens'));
    await expect(load().googleToken()).resolves.toEqual({ token: 'g-id', accessToken: undefined, fullName: 'Nick P' });
  });

  it('has no name when Google sends none', async () => {
    mockGoogle.signIn.mockResolvedValue(googleSuccess({ name: null }));
    await expect(load().googleToken()).resolves.toMatchObject({ fullName: null });
  });

  it('treats a non-success response as a cancellation', async () => {
    const mod = load();
    mockGoogle.signIn.mockResolvedValue({ type: 'cancelled', data: null });
    await expect(mod.googleToken()).rejects.toBeInstanceOf(mod.AuthCancelledError);
  });

  it('refuses a success with no id token', async () => {
    mockGoogle.signIn.mockResolvedValue(googleSuccess({ idToken: null }));
    await expect(load().googleToken()).rejects.toThrow('Google sign-in returned no id token');
  });

  it('turns a cancelled native sign-in into a cancellation, without reporting it', async () => {
    const mod = load();
    mockGoogle.signIn.mockRejectedValue({ code: 'SIGN_IN_CANCELLED', message: 'cancelled' });
    await expect(mod.googleToken()).rejects.toBeInstanceOf(mod.AuthCancelledError);
    expect(mockCapture).not.toHaveBeenCalled();
  });

  it('classifies and reports any other failure, including missing Play services', async () => {
    mockPlatform.OS = 'android';
    mockGoogle.hasPlayServices.mockRejectedValue({ code: 'PLAY_SERVICES_NOT_AVAILABLE', message: 'no play' });
    const failure = await load().googleToken().catch((e: unknown) => e);
    expect(failure).toMatchObject({ name: 'GoogleSignInError' });
    expect(mockCapture).toHaveBeenCalledWith(
      failure,
      expect.objectContaining({ extra: { platform: 'android', message: 'no play' } }),
    );
  });
});
