import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import type { PromptOption } from '../../components/journal/promptGenerator';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('../../services/notifications', () => ({
  refreshReminderQuestions: jest.fn(), clearReminderAccountState: jest.fn(), retryReminderAnswers: jest.fn(),
}));
jest.mock('../../services/reminderAnswer', () => ({ retryPendingReminderAnswers: jest.fn() }));
jest.mock('../../services/appLockPreferences', () => ({ onAppLockChange: jest.fn(() => () => {}) }));
jest.mock('../../services/reminderAccountWatch', () => ({ noteReminderAccount: jest.fn(async () => false) }));

import { useReminderQuestions, type ReminderQuestionDeps } from '../useReminderQuestions';

let appListener: ((s: AppStateStatus) => void) | null = null;
const removeApp = jest.fn();
let lockListener: (() => void) | null = null;
const removeLock = jest.fn();

function deps(): ReminderQuestionDeps & { refresh: jest.Mock; retry: jest.Mock; clearAccount: jest.Mock; noteAccount: jest.Mock } {
  return {
    refresh: jest.fn(async () => {}),
    retry: jest.fn(async () => {}),
    clearAccount: jest.fn(async () => {}),
    noteAccount: jest.fn(async () => false),
    onLockChange: (listener) => {
      lockListener = listener;
      return removeLock;
    },
  };
}

const OPTION_A: PromptOption = { id: 's1', text: 'What does the critic want?', subject: null };
const OPTION_B: PromptOption = { id: null, text: 'Daily?', subject: { kind: 'part', id: 'p1' } };

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appListener = listener as (s: AppStateStatus) => void;
    return { remove: removeApp } as unknown as ReturnType<typeof AppState.addEventListener>;
  });
});

describe('useReminderQuestions (GOO-585)', () => {
  it('hands home’s questions to the reminders, and again only when they change', async () => {
    const d = deps();
    const hook = await renderHook(({ options }: { options: PromptOption[] }) => useReminderQuestions(options, 'uid-a', d), {
      initialProps: { options: [OPTION_A, OPTION_B] },
    });
    expect(d.refresh).toHaveBeenCalledTimes(1);
    expect(d.refresh.mock.calls[0][0].map((q: { key: string }) => q.key)).toEqual(['s1|What does the critic want?', 'part:p1|Daily?']);
    expect(d.refresh.mock.calls[0][1]).toBe('uid-a');
    await hook.rerender({ options: [{ ...OPTION_A }, { ...OPTION_B }] });
    expect(d.refresh).toHaveBeenCalledTimes(1);
    await hook.rerender({ options: [OPTION_B] });
    expect(d.refresh).toHaveBeenCalledTimes(2);
  });

  it('retries kept answers at once and on every return to the foreground, rebuilding the reminders', async () => {
    const d = deps();
    const hook = await renderHook(() => useReminderQuestions([OPTION_A], 'uid-a', d));
    expect(d.retry).toHaveBeenCalledTimes(1);
    await act(async () => appListener?.('background'));
    expect(d.retry).toHaveBeenCalledTimes(1);
    await act(async () => appListener?.('active'));
    expect(d.retry).toHaveBeenCalledTimes(2);
    expect(d.refresh).toHaveBeenLastCalledWith(expect.any(Array), 'uid-a', true);
    await hook.unmount();
    expect(removeApp).toHaveBeenCalled();
    expect(removeLock).toHaveBeenCalled();
  });

  it('rebuilds the reminders when the app lock changes', async () => {
    const d = deps();
    await renderHook(() => useReminderQuestions([OPTION_A], 'uid-a', d));
    d.refresh.mockClear();
    await act(async () => lockListener?.());
    expect(d.refresh).toHaveBeenCalledWith(expect.any(Array), 'uid-a', true);
  });

  it('defaults to the real reminders, answers and lock', async () => {
    const { refreshReminderQuestions } = jest.requireMock('../../services/notifications');
    const { retryReminderAnswers: retryPendingReminderAnswers } = jest.requireMock('../../services/notifications');
    const { onAppLockChange } = jest.requireMock('../../services/appLockPreferences');
    await renderHook(() => useReminderQuestions([OPTION_A], 'uid-a'));
    expect(refreshReminderQuestions).toHaveBeenCalled();
    expect(retryPendingReminderAnswers).toHaveBeenCalled();
    const registered = (onAppLockChange as jest.Mock).mock.calls[0][0] as () => void;
    registered();
    expect(refreshReminderQuestions).toHaveBeenLastCalledWith(expect.any(Array), 'uid-a', true);
  });

  it('clears the last account’s reminders and answers on a sign-out it sees, then rebuilds', async () => {
    const d = deps();
    const hook = await renderHook(({ uid }: { uid: string | null }) => useReminderQuestions([OPTION_A], uid, d), {
      initialProps: { uid: null as string | null },
    });
    await hook.rerender({ uid: 'uid-a' });
    expect(d.clearAccount).not.toHaveBeenCalled();
    expect(d.noteAccount).toHaveBeenLastCalledWith('uid-a', d.clearAccount);
    d.refresh.mockClear();
    await act(async () => { await hook.rerender({ uid: null }); }); // signed out, or deleted
    expect(d.clearAccount).toHaveBeenCalledTimes(1);
    expect(d.refresh).toHaveBeenLastCalledWith(expect.any(Array), null, true);
  });

  it('catches an account change that happened while it was unmounted (locked), on its next mount', async () => {
    const d = deps();
    d.noteAccount.mockResolvedValueOnce(true); // the device noted uid-a; uid-b is signed in now
    await act(async () => { await renderHook(() => useReminderQuestions([OPTION_A], 'uid-b', d)); });
    expect(d.noteAccount).toHaveBeenCalledWith('uid-b', d.clearAccount);
    expect(d.refresh).toHaveBeenLastCalledWith(expect.any(Array), 'uid-b', true);
  });
});
