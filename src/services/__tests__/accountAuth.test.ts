import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAccount, signIn, signOut, SIGNED_OUT } from '../accountAuth';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const removeItem = AsyncStorage.removeItem as jest.Mock;

beforeEach(() => {
  getItem.mockReset();
  setItem.mockReset();
  removeItem.mockReset();
});

describe('getAccount', () => {
  it('is signed out when nothing stored', async () => {
    getItem.mockResolvedValue(null);
    expect(await getAccount()).toEqual(SIGNED_OUT);
  });

  it('returns a stored signed-in account', async () => {
    getItem.mockResolvedValue(JSON.stringify({ signedIn: true, provider: 'apple', name: 'Nick' }));
    expect(await getAccount()).toEqual({ signedIn: true, provider: 'apple', name: 'Nick' });
  });

  it('defaults a missing name to null', async () => {
    getItem.mockResolvedValue(JSON.stringify({ signedIn: true, provider: 'google' }));
    expect(await getAccount()).toEqual({ signedIn: true, provider: 'google', name: null });
  });

  it('treats an unknown provider as signed out', async () => {
    getItem.mockResolvedValue(JSON.stringify({ signedIn: true, provider: 'facebook' }));
    expect(await getAccount()).toEqual(SIGNED_OUT);
  });

  it('treats signedIn:false as signed out', async () => {
    getItem.mockResolvedValue(JSON.stringify({ signedIn: false, provider: 'google' }));
    expect(await getAccount()).toEqual(SIGNED_OUT);
  });

  it('falls back to signed out on corrupt JSON', async () => {
    getItem.mockResolvedValue('{broken');
    expect(await getAccount()).toEqual(SIGNED_OUT);
  });

  it('falls back when parsed value is not an object', async () => {
    getItem.mockResolvedValue('7');
    expect(await getAccount()).toEqual(SIGNED_OUT);
  });
});

describe('signIn', () => {
  it('persists and returns the account with a default null name', async () => {
    const account = await signIn('google');
    expect(account).toEqual({ signedIn: true, provider: 'google', name: null });
    expect(setItem).toHaveBeenCalledWith('goodparts:account', JSON.stringify(account));
  });

  it('persists a provided name', async () => {
    const account = await signIn('apple', 'Nick');
    expect(account).toEqual({ signedIn: true, provider: 'apple', name: 'Nick' });
    expect(setItem).toHaveBeenCalledWith('goodparts:account', JSON.stringify(account));
  });
});

describe('signOut', () => {
  it('clears storage and returns signed-out', async () => {
    expect(await signOut()).toEqual(SIGNED_OUT);
    expect(removeItem).toHaveBeenCalledWith('goodparts:account');
  });
});
