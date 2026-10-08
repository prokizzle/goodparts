/** The launch bind's production wiring: the live session, AsyncStorage markers, auth's sign-in flag. */
import { fakeAccessToken } from './testJwt';

const SID = '6f1c1d52-6d1e-4c8a-9f0e-1a2b3c4d5e6f';
const ANON = { access_token: fakeAccessToken({ sub: 'anon-1', session_id: SID, is_anonymous: true }) };

const mockGetItem = jest.fn();
const mockSetItem = jest.fn();
const mockGetSession = jest.fn();
const mockIsNativeSignInActive = jest.fn();
const mockBindMintedSession = jest.fn();
const mockOweRefresh = jest.fn();
const mockBreadcrumb = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: (...a: unknown[]) => mockGetItem(...a),
  setItem: (...a: unknown[]) => mockSetItem(...a),
}));
jest.mock('../config', () => ({ supabase: { auth: { getSession: () => mockGetSession() } } }));
jest.mock('../auth', () => ({ isNativeSignInActive: () => mockIsNativeSignInActive() }));
jest.mock('../sessionBind', () => ({
  bindMintedSession: (...a: unknown[]) => mockBindMintedSession(...a),
  oweBoundSessionRefresh: (...a: unknown[]) => mockOweRefresh(...a),
}));
jest.mock('../../services/sentry', () => ({ addAppBreadcrumb: (...a: unknown[]) => mockBreadcrumb(...a) }));

type Module = typeof import('../ensureBoundOnLaunch');

/** A fresh module: the once-per-launch set lives in it. */
function load(): Module {
  let mod!: Module;
  jest.isolateModules(() => {
    mod = require('../ensureBoundOnLaunch');
  });
  return mod;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetItem.mockResolvedValue(null);
  mockSetItem.mockResolvedValue(undefined);
  mockGetSession.mockResolvedValue({ data: { session: ANON }, error: null });
  mockIsNativeSignInActive.mockReturnValue(false);
  mockBindMintedSession.mockResolvedValue('done');
});

it('asserts the anonymous session and stores the marker', async () => {
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('done');
  expect(mockBindMintedSession).toHaveBeenCalledWith(ANON, null, 'launch');
  expect(mockGetItem).toHaveBeenCalledWith(`goodparts:bound:${SID}`);
  expect(mockSetItem).toHaveBeenCalledWith(`goodparts:bound:${SID}`, '1');
});

it('owes one refresh after done, for the bootstrap to start, and none after any other outcome', async () => {
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('done');
  expect(mockOweRefresh).toHaveBeenCalledTimes(1);
  expect(mockOweRefresh).toHaveBeenCalledWith(ANON, 'launch');
  for (const outcome of ['absent', 'skipped', 'refused', 'failed']) {
    mockBindMintedSession.mockResolvedValueOnce(outcome);
    await expect(load().ensureBoundOnLaunch()).resolves.toBe(outcome);
  }
  expect(mockOweRefresh).toHaveBeenCalledTimes(1);
});

it('skips a marked session', async () => {
  mockGetItem.mockResolvedValue('1');
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('marked');
  expect(mockBindMintedSession).not.toHaveBeenCalled();
});

it('reads an unreadable marker as unmarked, still once per launch', async () => {
  mockGetItem.mockRejectedValue(new Error('storage'));
  const mod = load();
  await expect(mod.ensureBoundOnLaunch()).resolves.toBe('done');
  await expect(mod.ensureBoundOnLaunch()).resolves.toBe('attempted');
});

it('leaves a failed marker write as a breadcrumb', async () => {
  mockSetItem.mockRejectedValue(new Error('storage'));
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('done');
  expect(mockBreadcrumb).toHaveBeenCalledWith('auth', 'bind marker not saved', undefined, 'warning');
});

it('skips while auth says a sign-in is in flight', async () => {
  mockIsNativeSignInActive.mockReturnValue(true);
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('sign-in-active');
});

it('reports a failed session read as a breadcrumb and never throws', async () => {
  mockGetSession.mockRejectedValue(new Error('lock'));
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('error');
  expect(mockBreadcrumb).toHaveBeenCalledWith('auth', 'launch bind failed', undefined, 'warning');
});

it('reads a session read error as no session', async () => {
  mockGetSession.mockResolvedValue({ data: { session: null }, error: new Error('read') });
  await expect(load().ensureBoundOnLaunch()).resolves.toBe('no-session');
});
