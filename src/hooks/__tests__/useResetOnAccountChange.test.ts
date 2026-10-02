import { renderHook } from '@testing-library/react-native';
import { accountDataKey, isSameAccount, useResetOnAccountChange } from '../useResetOnAccountChange';

describe('useResetOnAccountChange', () => {
  it('does not reset on mount', async () => {
    // A screen mounted just after sign-in has loaded valid data; clearing it because the ref
    // started empty would throw that away on every navigation.
    const reset = jest.fn();

    await renderHook(({ uid }: { uid: string | null }) => useResetOnAccountChange(uid, reset), {
      initialProps: { uid: 'user-a' as string | null },
    });

    expect(reset).not.toHaveBeenCalled();
  });

  it('resets when the account changes while the screen stays mounted', async () => {
    const reset = jest.fn();
    const { rerender } = await renderHook(({ uid }: { uid: string | null }) => useResetOnAccountChange(uid, reset), {
      initialProps: { uid: 'user-a' as string | null },
    });

    await rerender({ uid: 'user-b' });

    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('resets when the user signs out', async () => {
    const reset = jest.fn();
    const { rerender } = await renderHook(({ uid }: { uid: string | null }) => useResetOnAccountChange(uid, reset), {
      initialProps: { uid: 'user-a' as string | null },
    });

    await rerender({ uid: null });

    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('does not reset when the uid is re-rendered unchanged', async () => {
    // Any store write re-runs the selector; only a different account is a reason to discard.
    const reset = jest.fn();
    const { rerender } = await renderHook(({ uid }: { uid: string | null }) => useResetOnAccountChange(uid, reset), {
      initialProps: { uid: 'user-a' as string | null },
    });

    await rerender({ uid: 'user-a' });

    expect(reset).not.toHaveBeenCalled();
  });

  it('resets once per change, not once per render', async () => {
    const reset = jest.fn();
    const { rerender } = await renderHook(({ uid }: { uid: string | null }) => useResetOnAccountChange(uid, reset), {
      initialProps: { uid: 'user-a' as string | null },
    });

    await rerender({ uid: 'user-b' });
    await rerender({ uid: 'user-b' });
    await rerender({ uid: 'user-b' });

    expect(reset).toHaveBeenCalledTimes(1);
  });

  it('resets when rows move into the same account', async () => {
    // A merge claim redeemed after the sign-in swap keeps the uid; the screen's answer from
    // before the rows arrived must not stand (GOO-523).
    const reset = jest.fn();
    const { rerender } = await renderHook(
      ({ accountKey }: { accountKey: string | null }) => useResetOnAccountChange(accountKey, reset),
      { initialProps: { accountKey: accountDataKey('user-a', 0) } },
    );

    await rerender({ accountKey: accountDataKey('user-a', 1) });

    expect(reset).toHaveBeenCalledTimes(1);
  });
});

describe('accountDataKey', () => {
  it('is null with no account, whatever the generation', () => {
    expect(accountDataKey(null, 3)).toBeNull();
  });

  it('changes with the account and with the generation, and only then', () => {
    expect(accountDataKey('user-a', 0)).not.toBe(accountDataKey('user-b', 0));
    expect(accountDataKey('user-a', 0)).not.toBe(accountDataKey('user-a', 1));
    expect(accountDataKey('user-a', 1)).toBe(accountDataKey('user-a', 1));
  });
});

describe('isSameAccount', () => {
  it('is the same account across a data generation, and not across a uid or a sign-out', () => {
    expect(isSameAccount(accountDataKey('user-a', 0), accountDataKey('user-a', 1))).toBe(true);
    expect(isSameAccount(accountDataKey('user-a', 0), accountDataKey('user-b', 0))).toBe(false);
    expect(isSameAccount(accountDataKey('user-a', 0), null)).toBe(false);
    expect(isSameAccount(null, accountDataKey('user-a', 0))).toBe(false);
  });
});
