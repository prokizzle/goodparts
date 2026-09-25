import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
let pref: typeof import('../readPromptsAloudPreference') & typeof import('../readPromptsAloudMode');

beforeEach(() => {
  getItem.mockReset();
  setItem.mockReset();
  jest.isolateModules(() => { pref = { ...require('../readPromptsAloudPreference'), ...require('../readPromptsAloudMode') }; });
});

it('is off until the stored preference says otherwise', async () => {
  expect(pref.isReadPromptsAloudEnabled()).toBe(false);
  getItem.mockResolvedValue(null);
  await expect(pref.loadReadPromptsAloudPreference()).resolves.toBe(false);
  getItem.mockResolvedValue('true');
  await expect(pref.loadReadPromptsAloudPreference()).resolves.toBe(true);
  expect(pref.isReadPromptsAloudEnabled()).toBe(true);
});

it('saves a toggle, then tells subscribers, once per actual change', async () => {
  setItem.mockResolvedValue(undefined);
  const listener = jest.fn();
  const unsubscribe = pref.subscribeReadPromptsAloud(listener);
  await pref.setReadPromptsAloudEnabled(true);
  expect(setItem).toHaveBeenCalledWith('goodparts:readPromptsAloud', 'true');
  expect(pref.isReadPromptsAloudEnabled()).toBe(true);
  await pref.setReadPromptsAloudEnabled(true);
  expect(listener).toHaveBeenCalledTimes(1);
  unsubscribe();
  await pref.setReadPromptsAloudEnabled(false);
  expect(setItem).toHaveBeenLastCalledWith('goodparts:readPromptsAloud', 'false');
  expect(listener).toHaveBeenCalledTimes(1);
});

it('leaves the setting unchanged when the save fails', async () => {
  setItem.mockRejectedValue(new Error('storage full'));
  await expect(pref.setReadPromptsAloudEnabled(true)).rejects.toThrow('storage full');
  expect(pref.isReadPromptsAloudEnabled()).toBe(false);
});

it('propagates a failed read to the settings screen', async () => {
  getItem.mockRejectedValue(new Error('storage unavailable'));
  await expect(pref.loadReadPromptsAloudPreference()).rejects.toThrow('storage unavailable');
});

it('does not let a stale read overwrite a newer toggle', async () => {
  let finishRead!: (value: string | null) => void;
  getItem.mockReturnValue(new Promise((resolve) => { finishRead = resolve; }));
  setItem.mockResolvedValue(undefined);
  const read = pref.loadReadPromptsAloudPreference();
  await pref.setReadPromptsAloudEnabled(true);
  finishRead('false');
  await expect(read).resolves.toBe(false);
  expect(pref.isReadPromptsAloudEnabled()).toBe(true);
});
