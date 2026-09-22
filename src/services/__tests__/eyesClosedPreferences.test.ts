import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  loadEyesClosedRecordingPreference,
  setEyesClosedRecordingEnabled,
} from '../eyesClosedPreferences';
import { isEyesClosedRecordingEnabled } from '../eyesClosedMode';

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

it('defaults off and hydrates the stored preference', async () => {
  getItem.mockResolvedValue(null);
  await expect(loadEyesClosedRecordingPreference()).resolves.toBe(false);
  expect(isEyesClosedRecordingEnabled()).toBe(false);

  getItem.mockResolvedValue('true');
  await expect(loadEyesClosedRecordingPreference()).resolves.toBe(true);
  expect(isEyesClosedRecordingEnabled()).toBe(true);
});

it('updates the synchronous recording snapshot after persistence', async () => {
  setItem.mockResolvedValue(undefined);
  await setEyesClosedRecordingEnabled(true);
  expect(setItem).toHaveBeenCalledWith('goodparts:eyesClosedRecording', 'true');
  expect(isEyesClosedRecordingEnabled()).toBe(true);

  await setEyesClosedRecordingEnabled(false);
  expect(setItem).toHaveBeenLastCalledWith('goodparts:eyesClosedRecording', 'false');
  expect(isEyesClosedRecordingEnabled()).toBe(false);
});

it('propagates storage read failures to the settings screen', async () => {
  getItem.mockRejectedValue(new Error('storage unavailable'));
  await expect(loadEyesClosedRecordingPreference()).rejects.toThrow('storage unavailable');
});

it('does not let a stale read overwrite a newer toggle', async () => {
  let finishRead!: (value: string | null) => void;
  getItem.mockReturnValue(new Promise((resolve) => { finishRead = resolve; }));
  setItem.mockResolvedValue(undefined);
  const read = loadEyesClosedRecordingPreference();
  await setEyesClosedRecordingEnabled(true);
  finishRead('false');
  await read;
  expect(isEyesClosedRecordingEnabled()).toBe(true);
});
