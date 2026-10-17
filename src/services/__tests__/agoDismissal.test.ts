import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAgoDismissal, saveAgoDismissal } from '../agoDismissal';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const KEY = 'goodparts:ago-dismissed';

beforeEach(() => {
  getItem.mockReset();
  setItem.mockReset();
});

describe('agoDismissal (GOO-766)', () => {
  it('reads back what it saved', async () => {
    await saveAgoDismissal({ day: 20742, entryId: 'e1' });
    expect(setItem).toHaveBeenCalledWith(KEY, JSON.stringify({ day: 20742, entryId: 'e1' }));
    getItem.mockResolvedValueOnce(setItem.mock.calls[0][1]);
    await expect(getAgoDismissal()).resolves.toEqual({ day: 20742, entryId: 'e1' });
    expect(getItem).toHaveBeenCalledWith(KEY);
  });

  it('is null when nothing is stored, or the value is corrupt', async () => {
    for (const raw of [null, 'not json', '7', '{"day":"x","entryId":"e1"}', '{"day":1,"entryId":""}', '{"day":1}']) {
      getItem.mockResolvedValueOnce(raw);
      await expect(getAgoDismissal()).resolves.toBeNull();
    }
  });

  it('never rejects when storage fails', async () => {
    getItem.mockRejectedValueOnce(new Error('disk'));
    await expect(getAgoDismissal()).resolves.toBeNull();
    setItem.mockRejectedValueOnce(new Error('disk'));
    await expect(saveAgoDismissal({ day: 1, entryId: 'e1' })).resolves.toBeUndefined();
  });
});
