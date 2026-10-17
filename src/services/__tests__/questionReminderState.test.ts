import AsyncStorage from '@react-native-async-storage/async-storage';
import { getAskedQuestion, saveAskedQuestion } from '../questionReminderState';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() }));

const storage = AsyncStorage as unknown as { getItem: jest.Mock; setItem: jest.Mock; removeItem: jest.Mock };
const KEY = 'goodparts:reminder-question-asked';

beforeEach(() => jest.clearAllMocks());

describe('questionReminderState (GOO-585)', () => {
  it('reads back what it saved, and clears for null', async () => {
    const asked = { key: 's1|Q?', atMs: 5, firedKey: null };
    await saveAskedQuestion(asked);
    expect(storage.setItem).toHaveBeenCalledWith(KEY, JSON.stringify(asked));
    storage.getItem.mockResolvedValueOnce(storage.setItem.mock.calls[0][1]);
    await expect(getAskedQuestion()).resolves.toEqual(asked);
    await saveAskedQuestion(null);
    expect(storage.removeItem).toHaveBeenCalledWith(KEY);
  });

  it('is null when nothing is stored, the value is corrupt, or storage fails', async () => {
    for (const raw of [null, 'not json', '3', '{"key":1,"atMs":1,"firedKey":null}', '{"key":null,"atMs":"x","firedKey":null}', '{"key":null,"atMs":1,"firedKey":2}']) {
      storage.getItem.mockResolvedValueOnce(raw);
      await expect(getAskedQuestion()).resolves.toBeNull();
    }
    storage.getItem.mockRejectedValueOnce(new Error('disk'));
    await expect(getAskedQuestion()).resolves.toBeNull();
  });

  it('never rejects on a failed write', async () => {
    storage.setItem.mockRejectedValueOnce(new Error('disk'));
    await expect(saveAskedQuestion({ key: null, atMs: 1, firedKey: null })).resolves.toBeUndefined();
  });
});
