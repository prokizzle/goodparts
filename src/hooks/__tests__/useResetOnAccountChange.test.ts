import { renderHook } from '@testing-library/react-native';
import { useResetOnAccountChange } from '../useResetOnAccountChange';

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
});
