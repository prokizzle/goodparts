import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import * as Network from 'expo-network';
import { useWhisperModelPreparation } from '../useWhisperModelPreparation';
import { isWhisperModelDownloaded, prefetchWhisperModel } from '../../services/recording';

jest.mock('../../services/recording', () => ({ isWhisperModelDownloaded: jest.fn(), prefetchWhisperModel: jest.fn() }));
jest.mock('expo-network', () => ({ addNetworkStateListener: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
const downloaded = isWhisperModelDownloaded as jest.Mock;
const prepare = prefetchWhisperModel as jest.Mock;
let network: (state: Network.NetworkState) => void;
let appState: (state: AppStateStatus) => void;
const removeNetwork = jest.fn(), removeApp = jest.fn();
const flush = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };
const tick = async () => { await act(async () => { await jest.advanceTimersByTimeAsync(0); }); };
beforeEach(() => {
  jest.useFakeTimers(); jest.resetAllMocks();
  downloaded.mockResolvedValue(true); prepare.mockRejectedValue(new Error('offline'));
  (Network.addNetworkStateListener as jest.Mock).mockImplementation(cb => { network = cb; return { remove: removeNetwork }; });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, cb) => { appState = cb; return { remove: removeApp }; });
});
afterEach(() => { jest.restoreAllMocks(); jest.useRealTimers(); });

it('retries on reconnection, coalesces events and stops retrying after success', async () => {
  const { result } = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  expect(result.current.state.phase).toBe('error');
  prepare.mockResolvedValue(undefined);
  await act(async () => { network({ isConnected: false }); network({ isConnected: true, isInternetReachable: false }); });
  await tick(); expect(prepare).toHaveBeenCalledTimes(1);
  await act(async () => { network({ isConnected: true }); network({ isConnected: true }); result.current.retry(); });
  expect(result.current.state.phase).toBe('error');
  await tick(); expect(result.current.state.phase).toBe('ready'); expect(prepare).toHaveBeenCalledTimes(2);
  await act(async () => { network({ isConnected: false }); network({ isConnected: true }); });
  await tick(); expect(prepare).toHaveBeenCalledTimes(2);
});
it('retries after foreground return and preserves the error until the next tick for manual retry', async () => {
  const { result } = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { result.current.retry(); result.current.retry(); });
  expect(result.current.state.phase).toBe('error'); await tick(); expect(prepare).toHaveBeenCalledTimes(2);
  prepare.mockResolvedValue(undefined);
  await act(async () => { appState('background'); appState('active'); appState('active'); });
  await tick(); expect(result.current.state.phase).toBe('ready'); expect(prepare).toHaveBeenCalledTimes(3);
});
it('removes subscriptions and queued retries when disabled or unmounted', async () => {
  const hook = await renderHook(({ enabled }: { enabled: boolean }) => useWhisperModelPreparation(enabled), { initialProps: { enabled: true } }); await flush();
  await act(async () => hook.result.current.retry());
  await hook.rerender({ enabled: false }); await tick();
  expect(prepare).toHaveBeenCalledTimes(1); expect(removeNetwork).toHaveBeenCalledTimes(1); expect(removeApp).toHaveBeenCalledTimes(1);
  expect(hook.result.current.state.phase).toBe('idle');
  await hook.rerender({ enabled: true }); await flush();
  await act(async () => hook.result.current.retry()); await hook.unmount(); await tick();
  expect(prepare).toHaveBeenCalledTimes(2); expect(removeNetwork).toHaveBeenCalledTimes(2);
});
it('ignores events during preparation and late progress after disable', async () => {
  downloaded.mockResolvedValue(false);
  let finish!: () => void; let progress!: (n: number) => void;
  prepare.mockImplementation(cb => { progress = cb; return new Promise<void>(resolve => { finish = resolve; }); });
  const hook = await renderHook(({ enabled }: { enabled: boolean }) => useWhisperModelPreparation(enabled), { initialProps: { enabled: true } }); await flush();
  await act(async () => { network({ isConnected: true }); appState('active'); hook.result.current.retry(); progress(2); });
  await tick(); expect(prepare).toHaveBeenCalledTimes(1); expect(hook.result.current.state.progress).toBe(1);
  await hook.rerender({ enabled: false }); await act(async () => { progress(0.5); finish(); });
  expect(hook.result.current.state.phase).toBe('idle');
});
it('retries after a restoration event that overlapped a failing attempt', async () => {
  let reject!: (error: Error) => void;
  prepare.mockImplementationOnce(() => new Promise<void>((_resolve, rejectPrep) => { reject = rejectPrep; }));
  const { result } = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { network({ isConnected: true }); });
  prepare.mockResolvedValue(undefined);
  await act(async () => { reject(new Error('offline')); }); await flush(); await tick();
  expect(prepare).toHaveBeenCalledTimes(2); expect(result.current.state.phase).toBe('ready');
});
it('treats an unknown connectivity reading as online', async () => {
  const { result } = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  expect(result.current.state.phase).toBe('error');
  prepare.mockResolvedValue(undefined);
  // The native layer can report null despite the typings — that is what isOnline absorbs.
  const unknownReading = { isConnected: null } as unknown as Network.NetworkState;
  await act(async () => { network({ isConnected: false }); network(unknownReading); });
  await tick(); expect(prepare).toHaveBeenCalledTimes(2);
});

it('retries when cellular becomes Wi-Fi without an offline event', async () => {
  const { result } = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { network({ type: 'CELLULAR' as Network.NetworkStateType, isConnected: true }); });
  await tick();
  prepare.mockResolvedValue(undefined);
  await act(async () => { network({ type: 'WIFI' as Network.NetworkStateType, isConnected: true }); });
  await tick();
  expect(result.current.state.phase).toBe('ready');
});
