import { act, renderHook } from '@testing-library/react-native';
import { useTrialNotice } from '../useTrialNotice';
import { markTrialNoticeShown, readTrialNoticeShown } from '../../services/trialNotices';

jest.mock('../../services/trialNotices', () => ({
  readTrialNoticeShown: jest.fn(),
  markTrialNoticeShown: jest.fn(async () => {}),
}));

const read = readTrialNoticeShown as jest.Mock;
const mark = markTrialNoticeShown as jest.Mock;

// Due exactly when the flag reads unshown, like oneLeftNoticeDue at the one_left moment.
const dueWhenUnshown = (shown: boolean | null) => shown === false;

beforeEach(() => {
  jest.clearAllMocks();
  read.mockResolvedValue(false);
});

async function settle() {
  await act(async () => {});
}

describe('useTrialNotice', () => {
  it('shows once the flag reads unshown, and marks it shown for the account at once', async () => {
    const { result } = await renderHook(() => useTrialNotice('one_left', 'uid-a', dueWhenUnshown));
    await settle();
    expect(read).toHaveBeenCalledWith('one_left', 'uid-a');
    expect(result.current.visible).toBe(true);
    expect(mark).toHaveBeenCalledWith('one_left', 'uid-a');
  });

  it('stays up for this showing after it is marked, until dismissed', async () => {
    const { result, rerender } = await renderHook(() => useTrialNotice('one_left', 'uid-a', dueWhenUnshown));
    await settle();
    await rerender({});
    expect(result.current.visible).toBe(true);
    await act(async () => result.current.dismiss());
    expect(result.current.visible).toBe(false);
    expect(mark).toHaveBeenCalledTimes(1);
  });

  it('never shows a notice the account has seen', async () => {
    read.mockResolvedValue(true);
    const { result } = await renderHook(() => useTrialNotice('close_of_trial', 'uid-a', dueWhenUnshown));
    await settle();
    expect(result.current.visible).toBe(false);
    expect(mark).not.toHaveBeenCalled();
  });

  it('shows nothing signed out, and nothing when the moment is not due', async () => {
    const signedOut = await renderHook(() => useTrialNotice('one_left', null, dueWhenUnshown));
    await settle();
    expect(signedOut.result.current.visible).toBe(false);
    expect(read).not.toHaveBeenCalled();

    const notDue = await renderHook(() => useTrialNotice('one_left', 'uid-a', () => false));
    await settle();
    expect(notDue.result.current.visible).toBe(false);
    expect(mark).not.toHaveBeenCalled();
  });

  it('hides on account change and reads the new account afresh', async () => {
    const { result, rerender } = await renderHook(
      ({ uid }: { uid: string }) => useTrialNotice('one_left', uid, dueWhenUnshown),
      { initialProps: { uid: 'uid-a' } },
    );
    await settle();
    expect(result.current.visible).toBe(true);

    read.mockResolvedValue(true);
    await rerender({ uid: 'uid-b' });
    expect(result.current.visible).toBe(false);
    await settle();
    expect(read).toHaveBeenLastCalledWith('one_left', 'uid-b');
    expect(result.current.visible).toBe(false);
  });

  it('hides a showing notice once it stops being due, and does not bring it back', async () => {
    // `moment` stands in for trialMoment: subscribing (or the paywall switch going off) makes it none.
    const dueAt = (moment: string) => (shown: boolean | null) => moment === 'one_left' && shown === false;
    const { result, rerender } = await renderHook(
      ({ moment }: { moment: string }) => useTrialNotice('one_left', 'uid-a', dueAt(moment)),
      { initialProps: { moment: 'one_left' } },
    );
    await settle();
    expect(result.current.visible).toBe(true);

    await rerender({ moment: 'none' });
    expect(result.current.visible).toBe(false);

    await rerender({ moment: 'one_left' });
    await settle();
    expect(result.current.visible).toBe(false);
    expect(mark).toHaveBeenCalledTimes(1);
  });

  it('does not bring back a shown notice when the first account returns, nor after sign-out', async () => {
    const { result, rerender } = await renderHook(
      ({ uid }: { uid: string | null }) => useTrialNotice('one_left', uid, dueWhenUnshown),
      { initialProps: { uid: 'uid-a' as string | null } },
    );
    await settle();
    expect(result.current.visible).toBe(true);

    read.mockResolvedValue(true);
    await rerender({ uid: 'uid-b' });
    await settle();
    await rerender({ uid: 'uid-a' });
    await settle();
    expect(result.current.visible).toBe(false);

    await rerender({ uid: null });
    await rerender({ uid: 'uid-a' });
    await settle();
    expect(result.current.visible).toBe(false);
  });

  it('drops a read that lands after the account changed', async () => {
    let resolveA!: (shown: boolean) => void;
    read.mockImplementationOnce(() => new Promise<boolean>((resolve) => { resolveA = resolve; }));
    read.mockResolvedValue(true);
    const { result, rerender } = await renderHook(
      ({ uid }: { uid: string }) => useTrialNotice('one_left', uid, dueWhenUnshown),
      { initialProps: { uid: 'uid-a' } },
    );
    await rerender({ uid: 'uid-b' });
    await settle();
    await act(async () => resolveA(false));
    expect(result.current.visible).toBe(false);
    expect(mark).not.toHaveBeenCalled();
  });
});
