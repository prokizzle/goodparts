import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSeedHistory, saveSeedHistory } from '../seedQuestionHistory';
import { EMPTY_SEED_HISTORY, type SeedHistory } from '../../components/journal/seedRotation';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const KEY = 'goodparts:seed-question-history';

beforeEach(() => {
  getItem.mockReset();
  setItem.mockReset();
});

describe('getSeedHistory', () => {
  it('reads a stored history', async () => {
    const stored: SeedHistory = {
      shown: { archetype: ['seed:arch:withdrawer:2'], focus: [], general: ['general:7'] },
      today: { day: 20700, id: 'general:7' },
    };
    getItem.mockResolvedValueOnce(JSON.stringify(stored));
    expect(await getSeedHistory()).toEqual(stored);
    expect(getItem).toHaveBeenCalledWith(KEY);
  });

  it('is empty when nothing is stored, or the value is not JSON or not an object', async () => {
    for (const value of [null, '{nope', '7', 'null']) {
      getItem.mockResolvedValueOnce(value);
      expect(await getSeedHistory()).toEqual(EMPTY_SEED_HISTORY);
    }
  });

  it('drops each malformed field on its own', async () => {
    getItem.mockResolvedValueOnce(
      JSON.stringify({ shown: { archetype: ['seed:arch:withdrawer:2', 4, ''], focus: 'x' }, today: { day: 'x', id: 'general:1' } }),
    );
    expect(await getSeedHistory()).toEqual({
      shown: { archetype: ['seed:arch:withdrawer:2'], focus: [], general: [] },
      today: null,
    });
    getItem.mockResolvedValueOnce(JSON.stringify({ shown: 3, today: { day: 5, id: '' } }));
    expect(await getSeedHistory()).toEqual(EMPTY_SEED_HISTORY);
    for (const today of [null, 'general:1']) {
      getItem.mockResolvedValueOnce(JSON.stringify({ shown: { general: ['general:1'] }, today }));
      expect((await getSeedHistory())?.today).toBeNull();
    }
  });

  // Review of GOO-1115: read as empty, an unreadable history was overwritten by the next save.
  it('never rejects: an unreadable history is null, not empty, so nothing writes over it', async () => {
    getItem.mockRejectedValueOnce(new Error('native IO error'));
    await expect(getSeedHistory()).resolves.toBeNull();
  });
});

describe('saveSeedHistory', () => {
  it('writes the history as JSON under its own key', async () => {
    const history: SeedHistory = { shown: { archetype: [], focus: ['seed:focus:self:0'], general: [] }, today: { day: 3, id: 'seed:focus:self:0' } };
    await saveSeedHistory(history);
    expect(setItem).toHaveBeenCalledWith(KEY, JSON.stringify(history));
  });

  it('never rejects: a failed write is tried again with the next pick', async () => {
    setItem.mockRejectedValueOnce(new Error('quota exceeded'));
    await expect(saveSeedHistory(EMPTY_SEED_HISTORY)).resolves.toBeUndefined();
  });
});
