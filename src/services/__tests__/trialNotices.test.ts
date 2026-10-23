import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  clearTrialNotices,
  closeOfTrialDue,
  markTrialNoticeShown,
  oneLeftNoticeDue,
  readTrialNoticeShown,
  trialEndingTakeId,
  trialNoticeKey,
} from '../trialNotices';
import { TRIAL_LIMIT } from '../../data/trial';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn(), multiRemove: jest.fn() },
}));

const getItem = AsyncStorage.getItem as jest.Mock;
const setItem = AsyncStorage.setItem as jest.Mock;
const multiRemove = AsyncStorage.multiRemove as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  getItem.mockResolvedValue(null);
  setItem.mockResolvedValue(undefined);
  multiRemove.mockResolvedValue(undefined);
});

describe('oneLeftNoticeDue', () => {
  it('is due once, with one free entry left and the flag read as unshown', () => {
    expect(oneLeftNoticeDue({ moment: 'one_left', shown: false })).toBe(true);
  });

  it('is not due once shown, before the flag is read, or at any other moment', () => {
    expect(oneLeftNoticeDue({ moment: 'one_left', shown: true })).toBe(false);
    expect(oneLeftNoticeDue({ moment: 'one_left', shown: null })).toBe(false);
    // A subscriber, the paywall switch off and an unread count all arrive as `none`.
    expect(oneLeftNoticeDue({ moment: 'none', shown: false })).toBe(false);
    expect(oneLeftNoticeDue({ moment: 'exhausted', shown: false })).toBe(false);
  });
});

describe('trialEndingTakeId', () => {
  const at = (n: number) => new Date(Date.UTC(2026, 9, n));
  const take = (n: number) => ({ id: `take-${n}`, createdAt: at(n) });
  const takes = (count: number) => Array.from({ length: count }, (_, i) => take(i + 1)).reverse();

  it('is the newest take once the takes number exactly the trial limit', () => {
    expect(trialEndingTakeId(takes(TRIAL_LIMIT), null)).toBe(`take-${TRIAL_LIMIT}`);
    expect(trialEndingTakeId([...takes(TRIAL_LIMIT)].reverse(), null)).toBe(`take-${TRIAL_LIMIT}`);
  });

  it('skips an import at the head of the feed', () => {
    const imported = { id: 'import-1', createdAt: at(30), source: 'import' };
    expect(trialEndingTakeId([imported, ...takes(TRIAL_LIMIT)], null)).toBe(`take-${TRIAL_LIMIT}`);
  });

  it('counts the server list of takes beyond the loaded page, once each', () => {
    const listed = takes(TRIAL_LIMIT);
    expect(trialEndingTakeId(listed.slice(0, 2), listed)).toBe(`take-${TRIAL_LIMIT}`);
  });

  it('is null with fewer or more takes than the limit, as after the fifth is deleted', () => {
    expect(trialEndingTakeId(takes(TRIAL_LIMIT - 1), null)).toBeNull();
    expect(trialEndingTakeId(takes(TRIAL_LIMIT + 1), null)).toBeNull();
  });

  it('is null when a take has no date to order by', () => {
    expect(trialEndingTakeId([{ id: 'undated' }, ...takes(TRIAL_LIMIT - 1)], null)).toBeNull();
  });
});

describe('closeOfTrialDue', () => {
  const due = { moment: 'exhausted', shown: false, entryCompleted: true, isTrialEndingTake: true } as const;

  it('is due once, on the newest entry once it completes, after the last free entry', () => {
    expect(closeOfTrialDue(due)).toBe(true);
  });

  it('is not due on an older or unfinished entry, once shown, before the read, or mid-trial', () => {
    expect(closeOfTrialDue({ ...due, isTrialEndingTake: false })).toBe(false);
    expect(closeOfTrialDue({ ...due, entryCompleted: false })).toBe(false);
    expect(closeOfTrialDue({ ...due, shown: true })).toBe(false);
    expect(closeOfTrialDue({ ...due, shown: null })).toBe(false);
    expect(closeOfTrialDue({ ...due, moment: 'none' })).toBe(false);
    expect(closeOfTrialDue({ ...due, moment: 'one_left' })).toBe(false);
  });
});

describe('the per-account shown flags', () => {
  it('keys each notice by the account, so another account starts unshown', () => {
    expect(trialNoticeKey('one_left', 'uid-a')).toBe('goodparts:trial-notice:one_left:uid-a');
    expect(trialNoticeKey('close_of_trial', 'uid-b')).toBe('goodparts:trial-notice:close_of_trial:uid-b');
  });

  it('reads unshown until marked, and shown after', async () => {
    expect(await readTrialNoticeShown('one_left', 'uid-a')).toBe(false);
    expect(getItem).toHaveBeenCalledWith('goodparts:trial-notice:one_left:uid-a');
    getItem.mockResolvedValue('true');
    expect(await readTrialNoticeShown('one_left', 'uid-a')).toBe(true);
  });

  it('reads an unreadable flag as shown, so a notice can never repeat', async () => {
    getItem.mockRejectedValue(new Error('storage unavailable'));
    expect(await readTrialNoticeShown('close_of_trial', 'uid-a')).toBe(true);
  });

  it('marks a notice shown, and a failed write is dropped quietly', async () => {
    await markTrialNoticeShown('close_of_trial', 'uid-a');
    expect(setItem).toHaveBeenCalledWith('goodparts:trial-notice:close_of_trial:uid-a', 'true');
    setItem.mockRejectedValue(new Error('storage full'));
    await expect(markTrialNoticeShown('one_left', 'uid-a')).resolves.toBeUndefined();
  });
});

describe('clearTrialNotices', () => {
  it('removes every notice flag of the deleted account, and only that account', async () => {
    await clearTrialNotices('uid-a');
    expect(multiRemove).toHaveBeenCalledWith([
      'goodparts:trial-notice:one_left:uid-a',
      'goodparts:trial-notice:close_of_trial:uid-a',
    ]);
  });

  it('never rejects when storage refuses', async () => {
    multiRemove.mockRejectedValue(new Error('storage unavailable'));
    await expect(clearTrialNotices('uid-a')).resolves.toBeUndefined();
  });
});
