import AsyncStorage from '@react-native-async-storage/async-storage';
import { noteReminderAccount } from '../reminderAccountWatch';

jest.mock('@react-native-async-storage/async-storage', () => {
  let stored: Record<string, string> = {};
  return {
    getItem: jest.fn(async (k: string) => stored[k] ?? null),
    setItem: jest.fn(async (k: string, v: string) => { stored[k] = v; }),
    __reset: () => { stored = {}; },
  };
});

const storage = AsyncStorage as unknown as { getItem: jest.Mock; setItem: jest.Mock };

beforeEach(() => {
  jest.clearAllMocks();
  (jest.requireMock('@react-native-async-storage/async-storage') as { __reset: () => void }).__reset();
});

describe('noteReminderAccount (GOO-585 review)', () => {
  it('clears nothing for the first account, or the same one again', async () => {
    const clear = jest.fn(async () => {});
    await expect(noteReminderAccount('uid-a', clear)).resolves.toBe(false);
    await expect(noteReminderAccount('uid-a', clear)).resolves.toBe(false);
    expect(clear).not.toHaveBeenCalled();
  });

  it('notices a change of account that happened while nothing was watching, and clears first', async () => {
    const clear = jest.fn(async () => {});
    await noteReminderAccount('uid-a', clear);
    // Locked, or the app was killed; account A signs out and B arrives. The next mount sees B.
    await expect(noteReminderAccount('uid-b', clear)).resolves.toBe(true);
    expect(clear).toHaveBeenCalledTimes(1);
    await expect(noteReminderAccount('uid-b', clear)).resolves.toBe(false);
  });

  it('notes nothing for no account: a launch reads null before the session is back', async () => {
    const clear = jest.fn(async () => {});
    await noteReminderAccount('uid-a', clear);
    await expect(noteReminderAccount(null, clear)).resolves.toBe(false);
    await expect(noteReminderAccount('uid-a', clear)).resolves.toBe(false);
    expect(clear).not.toHaveBeenCalled();
  });

  it('survives storage that cannot be read or written', async () => {
    const clear = jest.fn(async () => {});
    storage.getItem.mockRejectedValueOnce(new Error('disk'));
    storage.setItem.mockRejectedValueOnce(new Error('disk'));
    await expect(noteReminderAccount('uid-a', clear)).resolves.toBe(false);
    expect(clear).not.toHaveBeenCalled();
  });
});
