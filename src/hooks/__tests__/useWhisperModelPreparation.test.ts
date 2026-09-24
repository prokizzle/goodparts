import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import * as Network from 'expo-network';
import { useWhisperModelPreparation } from '../useWhisperModelPreparation';
import {
  isWhisperModelDownloaded,
  isContextInitializing,
  isTranscriptionInFlight,
  prefetchWhisperModel,
  releaseWhisper,
} from '../../services/recording';

jest.mock('../../services/recording', () => ({
  isWhisperModelDownloaded: jest.fn(),
  isContextInitializing: jest.fn(),
  isTranscriptionInFlight: jest.fn(),
  prefetchWhisperModel: jest.fn(),
  releaseWhisper: jest.fn(),
}));
jest.mock('expo-network', () => ({ addNetworkStateListener: jest.fn() }));
jest.mock('@sentry/react-native', () => ({ captureException: jest.fn() }));
const downloaded = isWhisperModelDownloaded as jest.Mock;
const prepare = prefetchWhisperModel as jest.Mock;
const contextInitializing = isContextInitializing as jest.Mock;
const inFlight = isTranscriptionInFlight as jest.Mock;
const release = releaseWhisper as jest.Mock;
let network: (state: Network.NetworkState) => void;
let appState: (state: AppStateStatus) => void;
const removeNetwork = jest.fn(), removeApp = jest.fn();
const flush = async () => { await act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); }); };
const tick = async () => { await act(async () => { await jest.advanceTimersByTimeAsync(0); }); };
const RELEASE_GRACE_MS = 1500;
const RELEASE_RETRY_MS = 5000;
const advance = async (ms: number) => { await act(async () => { await jest.advanceTimersByTimeAsync(ms); }); };
beforeEach(() => {
  jest.useFakeTimers(); jest.resetAllMocks();
  downloaded.mockResolvedValue(true); prepare.mockRejectedValue(new Error('offline'));
  contextInitializing.mockReturnValue(false);
  inFlight.mockReturnValue(false);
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
  // background arms a release timer, but 'active' arrives in the same batch —
  // whisperReleaseAction cancels it before it ever fires (see the dedicated
  // release tests below for that behavior in isolation).
  await act(async () => { appState('background'); appState('active'); appState('active'); });
  await tick(); expect(result.current.state.phase).toBe('ready'); expect(prepare).toHaveBeenCalledTimes(3);
});
it('releases the model on backgrounding (after the grace window) and re-prepares on return even after a successful prepare', async () => {
  prepare.mockResolvedValue(undefined);
  const { result } = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  expect(result.current.state.phase).toBe('ready'); expect(prepare).toHaveBeenCalledTimes(1);
  await act(async () => { appState('background'); });
  expect(release).not.toHaveBeenCalled();
  await advance(RELEASE_GRACE_MS);
  expect(release).toHaveBeenCalledTimes(1);
  // retry() alone would no-op here (the prior prepare succeeded, not failed) —
  // returning to foreground must force a re-prepare anyway.
  await act(async () => { appState('active'); });
  await tick();
  expect(prepare).toHaveBeenCalledTimes(2); expect(result.current.state.phase).toBe('ready');
});
it('treats "inactive" the same as backgrounding on both platforms', async () => {
  prepare.mockResolvedValue(undefined);
  await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { appState('inactive'); });
  await advance(RELEASE_GRACE_MS);
  expect(release).toHaveBeenCalledTimes(1);
});
it('cancels the deferred release when the app returns before the grace window elapses', async () => {
  prepare.mockResolvedValue(undefined);
  await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { appState('background'); appState('active'); });
  await advance(RELEASE_GRACE_MS);
  expect(release).not.toHaveBeenCalled();
  // Nothing was ever released, so returning to foreground must not force a redundant prepare.
  expect(prepare).toHaveBeenCalledTimes(1);
});
it('does not orphan a timer when background re-fires before the grace window elapses', async () => {
  prepare.mockResolvedValue(undefined);
  await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { appState('background'); appState('background'); });
  await advance(RELEASE_GRACE_MS);
  expect(release).toHaveBeenCalledTimes(1);
});
it('does not orphan a busy retry timer when a second leave-foreground event fires before it resolves', async () => {
  // iOS fires 'active' -> 'inactive' -> 'background' as two separate events on
  // a real backgrounding; if the first leaves a busy retry poll armed, the
  // second must not start an uncancelable duplicate timer (GOO-682 review).
  prepare.mockResolvedValue(undefined);
  inFlight.mockReturnValue(true);
  await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { appState('inactive'); });
  await advance(RELEASE_GRACE_MS); // arm fires, finds inFlight, reschedules a busy-retry poll
  await act(async () => { appState('background'); }); // must not orphan a second timer
  inFlight.mockReturnValue(false);
  await advance(RELEASE_RETRY_MS);
  expect(release).toHaveBeenCalledTimes(1);
});
it('clears a still-armed release timer on unmount (unmount itself releases once via its own best-effort fallback, not twice)', async () => {
  prepare.mockResolvedValue(undefined);
  const hook = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { appState('background'); });
  await hook.unmount(); // nothing busy — the unmount fallback itself releases
  expect(release).toHaveBeenCalledTimes(1);
  await advance(RELEASE_GRACE_MS); // the orphaned arm timer, if not cleared, would fire a second call
  expect(release).toHaveBeenCalledTimes(1);
});
it('does not release the model while a transcription is in flight', async () => {
  prepare.mockResolvedValue(undefined);
  inFlight.mockReturnValue(true);
  await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { appState('background'); });
  await advance(RELEASE_GRACE_MS);
  expect(release).not.toHaveBeenCalled();
});
it('retries the release until an in-flight transcription clears', async () => {
  prepare.mockResolvedValue(undefined);
  inFlight.mockReturnValue(true);
  await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { appState('background'); });
  await advance(RELEASE_GRACE_MS); // arm fires, finds in-flight, defers
  expect(release).not.toHaveBeenCalled();
  await advance(RELEASE_RETRY_MS); // still in flight — polled again, not released
  expect(release).not.toHaveBeenCalled();
  inFlight.mockReturnValue(false);
  await advance(RELEASE_RETRY_MS);
  expect(release).toHaveBeenCalledTimes(1);
});
it('releases the model on unmount even without a prior background transition (AppLockGate tears down RecordingProvider on lock, beating the release timer every time)', async () => {
  prepare.mockResolvedValue(undefined);
  const hook = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  expect(hook.result.current.state.phase).toBe('ready');
  await hook.unmount();
  expect(release).toHaveBeenCalledTimes(1);
});
it('does not release on unmount while a transcription is in flight (best-effort only — no timer survives unmount to retry)', async () => {
  prepare.mockResolvedValue(undefined);
  inFlight.mockReturnValue(true);
  const hook = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await hook.unmount();
  expect(release).not.toHaveBeenCalled();
});
it('does not release on unmount while still preparing', async () => {
  let resolvePrepare!: () => void;
  prepare.mockImplementationOnce(() => new Promise<void>(resolve => { resolvePrepare = resolve; }));
  const hook = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await hook.unmount();
  expect(release).not.toHaveBeenCalled();
  resolvePrepare();
});
it('does not double-release on unmount if the model was already released', async () => {
  prepare.mockResolvedValue(undefined);
  const hook = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { appState('background'); });
  await advance(RELEASE_GRACE_MS);
  expect(release).toHaveBeenCalledTimes(1);
  await hook.unmount();
  expect(release).toHaveBeenCalledTimes(1);
});
it('does not release (or mark released) while the initial warm-up is still preparing', async () => {
  let resolvePrepare!: () => void;
  prepare.mockImplementationOnce(() => new Promise<void>(resolve => { resolvePrepare = resolve; }));
  await renderHook(() => useWhisperModelPreparation(true)); await flush();
  await act(async () => { appState('background'); });
  await advance(RELEASE_GRACE_MS); // arm fires, this hook's own prepareWhisper() is still pending
  expect(release).not.toHaveBeenCalled();
  await advance(RELEASE_RETRY_MS);
  expect(release).not.toHaveBeenCalled(); // still preparing — polled, not released
  prepare.mockResolvedValue(undefined);
  await act(async () => { resolvePrepare(); });
  await advance(RELEASE_RETRY_MS);
  expect(release).toHaveBeenCalledTimes(1);
});
it('does not release while a DIFFERENT caller (onboarding/Settings) has the context mid-initialization', async () => {
  prepare.mockResolvedValue(undefined);
  await renderHook(() => useWhisperModelPreparation(true)); await flush(); // this hook's own prepare has already settled
  contextInitializing.mockReturnValue(true); // e.g. onboarding's own prefetchWhisperModel() call
  await act(async () => { appState('background'); });
  await advance(RELEASE_GRACE_MS);
  expect(release).not.toHaveBeenCalled();
  await advance(RELEASE_RETRY_MS);
  expect(release).not.toHaveBeenCalled();
  contextInitializing.mockReturnValue(false);
  await advance(RELEASE_RETRY_MS);
  expect(release).toHaveBeenCalledTimes(1);
});
it('queues a forced re-prepare instead of racing a network-triggered retry already in flight', async () => {
  // Reachable path for the race: the initial prepare FAILS (so releasing right
  // after is safe — nothing is preparing), then a network reconnect starts a
  // fresh prepare while still backgrounded, and foreground arrives before it settles.
  const { result } = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  expect(result.current.state.phase).toBe('error');
  await act(async () => { appState('background'); });
  await advance(RELEASE_GRACE_MS);
  expect(release).toHaveBeenCalledTimes(1);
  let resolveRetry!: () => void;
  prepare.mockImplementationOnce(() => new Promise<void>(resolve => { resolveRetry = resolve; }));
  await act(async () => { network({ isConnected: true }); });
  await tick(); // let the retry's 0ms timer fire and enter prepareWhisper()
  expect(prepare).toHaveBeenCalledTimes(2);
  // The network-triggered retry is still pending — foregrounding must queue, not race it.
  await act(async () => { appState('active'); });
  expect(prepare).toHaveBeenCalledTimes(2);
  prepare.mockResolvedValue(undefined);
  await act(async () => { resolveRetry(); });
  await tick();
  expect(prepare).toHaveBeenCalledTimes(3);
  expect(result.current.state.phase).toBe('ready');
});
it('queues a forced re-prepare even when foreground arrives before a network-triggered retry timer fires', async () => {
  // NetInfo and AppState are independent listeners that can both fire in the
  // same synchronous batch — 'active' must not race retry()'s scheduled 0ms
  // timer just because `preparing` hasn't flipped true yet (GOO-682 review).
  const { result } = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  expect(result.current.state.phase).toBe('error');
  await act(async () => { appState('background'); });
  await advance(RELEASE_GRACE_MS);
  expect(release).toHaveBeenCalledTimes(1);
  let resolveRetry!: () => void;
  prepare.mockImplementationOnce(() => new Promise<void>(resolve => { resolveRetry = resolve; }));
  // Both fire synchronously in the same batch — the network retry's 0ms timer
  // has not run yet, so `preparing` is still false when 'active' is handled.
  await act(async () => { network({ isConnected: true }); appState('active'); });
  expect(prepare).toHaveBeenCalledTimes(1); // not raced — still just the initial failed attempt
  await tick(); // now the retry's 0ms timer fires and enters prepareWhisper()
  expect(prepare).toHaveBeenCalledTimes(2);
  prepare.mockResolvedValue(undefined);
  await act(async () => { resolveRetry(); });
  await tick(); // the queued forced re-prepare now runs sequentially, not concurrently
  expect(prepare).toHaveBeenCalledTimes(3);
  expect(result.current.state.phase).toBe('ready');
});
it('does not leave a stale pendingRetry after a forced re-prepare wins the race', async () => {
  const { result } = await renderHook(() => useWhisperModelPreparation(true)); await flush();
  expect(result.current.state.phase).toBe('error');
  await act(async () => { appState('background'); });
  await advance(RELEASE_GRACE_MS);
  expect(release).toHaveBeenCalledTimes(1);
  let resolveRetry!: () => void;
  prepare.mockImplementationOnce(() => new Promise<void>(resolve => { resolveRetry = resolve; }));
  await act(async () => { network({ isConnected: true }); appState('active'); }); // queues pendingForcedPrepare
  await tick(); // retry's 0ms timer fires -> prepare #2 starts, in flight
  expect(prepare).toHaveBeenCalledTimes(2);
  // An unrelated second network blip arrives while #2 is still in flight —
  // preparing is true, so retry() only queues pendingRetry, it does not fire.
  await act(async () => { network({ isConnected: false }); network({ isConnected: true }); });
  prepare.mockRejectedValueOnce(new Error('offline')); // the forced re-prepare (#3) will fail
  await act(async () => { resolveRetry(); }); // #2 succeeds; pendingForcedPrepare wins over pendingRetry
  await tick(); // #3 (the forced re-prepare) runs and fails
  expect(prepare).toHaveBeenCalledTimes(3);
  expect(result.current.state.phase).toBe('error');
  // If the stale pendingRetry had survived #3's failure, its finally would
  // schedule an extra, untriggered #4 attempt off of an event nobody raised
  // against this outcome.
  await tick();
  expect(prepare).toHaveBeenCalledTimes(3);
});
it('does not fire a queued forced re-prepare once the hook has been disabled', async () => {
  const hook = await renderHook(
    ({ enabled }: { enabled: boolean }) => useWhisperModelPreparation(enabled),
    { initialProps: { enabled: true } },
  );
  await flush();
  expect(hook.result.current.state.phase).toBe('error');
  await act(async () => { appState('background'); });
  await advance(RELEASE_GRACE_MS);
  expect(release).toHaveBeenCalledTimes(1);
  let resolveRetry!: () => void;
  prepare.mockImplementationOnce(() => new Promise<void>(resolve => { resolveRetry = resolve; }));
  await act(async () => { network({ isConnected: true }); });
  await tick();
  expect(prepare).toHaveBeenCalledTimes(2);
  await act(async () => { appState('active'); }); // queues pendingForcedPrepare
  expect(prepare).toHaveBeenCalledTimes(2);
  await hook.rerender({ enabled: false });
  await act(async () => { resolveRetry(); });
  await tick();
  expect(prepare).toHaveBeenCalledTimes(2); // the queued forced prepare must not fire post-teardown
});
it('does not fire prepareWhisper from a stale AppState callback dispatched after teardown', async () => {
  prepare.mockResolvedValue(undefined);
  const hook = await renderHook(
    ({ enabled }: { enabled: boolean }) => useWhisperModelPreparation(enabled),
    { initialProps: { enabled: true } },
  );
  await flush();
  await act(async () => { appState('background'); });
  await advance(RELEASE_GRACE_MS);
  expect(release).toHaveBeenCalledTimes(1); // modelReleased is now true
  await hook.rerender({ enabled: false }); // cancelled = true; the disabled effect never re-subscribes
  // Simulate a native 'active' event already dispatched across the bridge —
  // `appState` still references the torn-down effect's stale listener.
  await act(async () => { appState('active'); });
  expect(prepare).toHaveBeenCalledTimes(1); // no second call from the stale callback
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
