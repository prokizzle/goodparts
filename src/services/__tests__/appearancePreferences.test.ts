import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  getAppearance,
  setThemeScheme,
  setTextSize,
  DEFAULT_APPEARANCE,
  TEXT_SCALE,
} from '../appearancePreferences';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;

beforeEach(() => {
  getItem.mockReset();
  setItem.mockReset();
});

describe('TEXT_SCALE', () => {
  it('maps medium to 1.0', () => {
    expect(TEXT_SCALE.medium).toBe(1.0);
    expect(TEXT_SCALE.small).toBeLessThan(1);
    expect(TEXT_SCALE.large).toBeGreaterThan(1);
  });
});

describe('getAppearance', () => {
  it('returns defaults when nothing stored', async () => {
    getItem.mockResolvedValue(null);
    expect(await getAppearance()).toEqual(DEFAULT_APPEARANCE);
  });

  it('returns stored valid prefs', async () => {
    getItem.mockResolvedValue(JSON.stringify({ scheme: 'dark', textSize: 'large' }));
    expect(await getAppearance()).toEqual({ scheme: 'dark', textSize: 'large' });
  });

  it('falls back to defaults on corrupt JSON', async () => {
    getItem.mockResolvedValue('{not json');
    expect(await getAppearance()).toEqual(DEFAULT_APPEARANCE);
  });

  it('falls back when parsed value is not an object', async () => {
    getItem.mockResolvedValue('123');
    expect(await getAppearance()).toEqual(DEFAULT_APPEARANCE);
  });

  it('falls back when parsed value is null', async () => {
    getItem.mockResolvedValue('null');
    expect(await getAppearance()).toEqual(DEFAULT_APPEARANCE);
  });

  it('defaults individual invalid fields', async () => {
    getItem.mockResolvedValue(JSON.stringify({ scheme: 'neon', textSize: 42 }));
    expect(await getAppearance()).toEqual(DEFAULT_APPEARANCE);
  });

  it('keeps a valid scheme while defaulting an invalid size', async () => {
    getItem.mockResolvedValue(JSON.stringify({ scheme: 'light', textSize: 'huge' }));
    expect(await getAppearance()).toEqual({ scheme: 'light', textSize: DEFAULT_APPEARANCE.textSize });
  });
});

describe('setThemeScheme', () => {
  it('merges scheme over existing prefs and persists', async () => {
    getItem.mockResolvedValue(JSON.stringify({ scheme: 'light', textSize: 'large' }));
    const next = await setThemeScheme('dark');
    expect(next).toEqual({ scheme: 'dark', textSize: 'large' });
    expect(setItem).toHaveBeenCalledWith('goodparts:appearance', JSON.stringify(next));
  });
});

describe('setTextSize', () => {
  it('merges textSize over existing prefs and persists', async () => {
    getItem.mockResolvedValue(null);
    const next = await setTextSize('small');
    expect(next).toEqual({ scheme: DEFAULT_APPEARANCE.scheme, textSize: 'small' });
    expect(setItem).toHaveBeenCalledWith('goodparts:appearance', JSON.stringify(next));
  });
});

describe('concurrent writes', () => {
  it('serializes a concurrent scheme + text-size change without losing either', async () => {
    let stored: string | null = JSON.stringify({ scheme: 'system', textSize: 'medium' });
    getItem.mockImplementation(async () => stored);
    setItem.mockImplementation(async (_k: string, v: string) => {
      stored = v;
    });
    await Promise.all([setThemeScheme('dark'), setTextSize('large')]);
    expect(JSON.parse(stored as string)).toEqual({ scheme: 'dark', textSize: 'large' });
  });

  it('recovers the write lock after a failed write', async () => {
    getItem.mockResolvedValue(null);
    setItem.mockRejectedValueOnce(new Error('disk full'));
    await expect(setThemeScheme('dark')).rejects.toThrow('disk full');
    setItem.mockResolvedValue(undefined);
    const next = await setTextSize('large');
    expect(next.textSize).toBe('large');
  });
});
