import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { AudioModule } from 'expo-audio';
import { usePermissions } from '../usePermissions';

jest.mock('expo-audio', () => ({ AudioModule: { getRecordingPermissionsAsync: jest.fn() } }));
const getPermissions = AudioModule.getRecordingPermissionsAsync as jest.Mock;

// usePermissions is on the coverage exclusion list, so a regression inside it is invisible to the
// threshold gate. Drive the real hook and mock only the native edge.
const flush = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };
const removeApp = jest.fn();
beforeEach(() => {
  jest.resetAllMocks();
  getPermissions.mockResolvedValue({ granted: true, canAskAgain: true });
  jest.spyOn(AppState, 'addEventListener').mockImplementation(() => ({ remove: removeApp }) as never);
});
afterEach(() => { jest.restoreAllMocks(); });

/** A promise plus the handles to settle it later, so two checks can be interleaved on purpose. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

it('reports a granted microphone', async () => {
  const { result } = await renderHook(() => usePermissions());
  await flush();
  expect(result.current.allGranted).toBe(true);
  expect(result.current.checkFailed).toBe(false);
  expect(result.current.canAskAgain).toBe(true);
});

it('treats a failed read as ungranted rather than leaving a stale grant', async () => {
  getPermissions.mockRejectedValue(new Error('native bridge unavailable'));
  const { result } = await renderHook(() => usePermissions());
  await flush();
  expect(result.current.allGranted).toBe(false);
  expect(result.current.checkFailed).toBe(true);
});

// GOO-531: `refresh` runs from two places — the AppState listener on foreground, and the grant
// handler right after requesting permission — so two checks can be in flight at once. Applying
// every result unconditionally makes the LAST TO SETTLE win, which is not the same as the newest
// answer: a slow earlier read that fails can land after a fast later read that succeeded, putting
// the user back on the error card with capture disabled despite the permission being granted.
// Only the newest check may write state.
it('ignores an older check that fails after a newer one succeeded', async () => {
  const stale = deferred<{ granted: boolean; canAskAgain: boolean }>();
  getPermissions.mockReturnValueOnce(stale.promise);
  const { result } = await renderHook(() => usePermissions());

  // The newer check starts second and settles first, granting the permission.
  getPermissions.mockResolvedValue({ granted: true, canAskAgain: true });
  await act(async () => { await result.current.refresh(); });
  expect(result.current.allGranted).toBe(true);

  // The older check now fails. It must not overwrite the newer, successful answer.
  await act(async () => { stale.reject(new Error('native bridge unavailable')); });
  await flush();

  expect(result.current.allGranted).toBe(true);
  expect(result.current.checkFailed).toBe(false);
});

it('ignores an older check that resolves ungranted after a newer grant', async () => {
  const stale = deferred<{ granted: boolean; canAskAgain: boolean }>();
  getPermissions.mockReturnValueOnce(stale.promise);
  const { result } = await renderHook(() => usePermissions());

  getPermissions.mockResolvedValue({ granted: true, canAskAgain: true });
  await act(async () => { await result.current.refresh(); });

  await act(async () => { stale.resolve({ granted: false, canAskAgain: false }); });
  await flush();

  expect(result.current.allGranted).toBe(true);
  expect(result.current.canAskAgain).toBe(true);
});
