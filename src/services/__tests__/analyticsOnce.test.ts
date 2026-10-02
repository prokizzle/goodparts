const mockStore = new Map<string, string>();
const mockGetItem = jest.fn(async (key: string) => mockStore.get(key) ?? null);
const mockSetItem = jest.fn(async (key: string, value: string) => {
  mockStore.set(key, value);
});
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: (key: string) => mockGetItem(key),
    setItem: (key: string, value: string) => mockSetItem(key, value),
  },
}));

function load(): typeof import('../analyticsOnce') {
  return require('../analyticsOnce');
}

beforeEach(() => {
  jest.resetModules();
  mockStore.clear();
  mockGetItem.mockClear();
  mockSetItem.mockClear();
});

describe('claimAnalyticsOnce', () => {
  it('claims once per install', async () => {
    const { claimAnalyticsOnce } = load();
    expect(await claimAnalyticsOnce('onboarding_completed')).toBe(true);
    expect(await claimAnalyticsOnce('onboarding_completed')).toBe(false);
    expect(mockStore.get('goodparts:analytics-once:onboarding_completed')).toBe('true');
  });

  it('gives exactly one of two concurrent claims the win', async () => {
    const { claimAnalyticsOnce } = load();
    const results = await Promise.all([
      claimAnalyticsOnce('first_session_started', 'prompt'),
      claimAnalyticsOnce('first_session_started', 'journal'),
    ]);
    expect(results).toEqual([true, false]);
    expect(mockSetItem).toHaveBeenCalledTimes(1);
    expect(mockStore.get('goodparts:analytics-once:first_session_started')).toBe('prompt');
  });

  it('keeps keys apart', async () => {
    const { claimAnalyticsOnce } = load();
    expect(await claimAnalyticsOnce('first_session_started')).toBe(true);
    expect(await claimAnalyticsOnce('first_session_completed')).toBe(true);
  });

  it('claims nothing when storage fails, and lets a later claim try again', async () => {
    mockSetItem.mockRejectedValueOnce(new Error('disk full'));
    const { claimAnalyticsOnce } = load();
    expect(await claimAnalyticsOnce('onboarding_completed')).toBe(false);
    expect(await claimAnalyticsOnce('onboarding_completed')).toBe(true);
  });
});

describe('readAnalyticsOnce', () => {
  it('reads the claimed value, or null', async () => {
    const { claimAnalyticsOnce, readAnalyticsOnce } = load();
    expect(await readAnalyticsOnce('first_session_started')).toBeNull();
    await claimAnalyticsOnce('first_session_started', 'insight');
    expect(await readAnalyticsOnce('first_session_started')).toBe('insight');
  });

  it('is null when storage fails', async () => {
    mockGetItem.mockRejectedValueOnce(new Error('locked'));
    const { readAnalyticsOnce } = load();
    expect(await readAnalyticsOnce('first_session_started')).toBeNull();
  });
});
