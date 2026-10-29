import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { toError } from '../utils/errors';
import { loadExpoNetwork } from '../services/expoNetwork';
import { isOnline, type NetworkStateLike } from '../services/network';
import {
  isWhisperModelDownloaded,
  isContextInitializing,
  isTranscriptionInFlight,
  prefetchWhisperModel,
  releaseWhisper,
} from '../services/recording';
import {
  initialWhisperPrepState,
  downloadedWhisperState,
  readyWhisperState,
  errorWhisperState,
  whisperReleaseAction,
} from './whisperPrepUtils';
import type { WhisperPrepState } from './whisperPrepUtils';

export type { WhisperPrepPhase, WhisperPrepState } from './whisperPrepUtils';

export function useWhisperModelPreparation(enabled: boolean) {
  const [state, setState] = useState<WhisperPrepState>(
    initialWhisperPrepState(enabled),
  );
  const retryRef = useRef(() => {});

  useEffect(() => {
    if (!enabled) {
      setState(initialWhisperPrepState(false));
      return;
    }

    let cancelled = false;
    let preparing = false;
    let failed = false;
    let pendingRetry = false;
    let pendingForcedPrepare = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const prepareWhisper = async () => {
      preparing = true;
      failed = false;
      setState(initialWhisperPrepState(true));
      try {
        const downloaded = await isWhisperModelDownloaded();
        if (cancelled) return;
        setState(downloaded ? downloadedWhisperState() : { phase: 'downloading', progress: 0 });
        if (downloaded) {
          await prefetchWhisperModel();
        } else {
          await prefetchWhisperModel((fraction) => {
            if (cancelled) return;
            setState({
              phase: 'downloading',
              progress: Math.min(Math.max(fraction, 0), 1),
            });
          });
        }
        if (!cancelled) setState(readyWhisperState());
      } catch (error) {
        // whisper.rn rejects with a plain { message } object, not an Error;
        // normalize so Sentry groups on the real message (GOODPARTS-IOS-W)
        // instead of "Object captured as exception with keys: message".
        Sentry.captureException(toError(error), {
          tags: {
            module: 'whisper',
            phase: 'prep',
            operation: 'model_download',
            flow: 'whisperPrep',
          },
        });
        if (!cancelled) {
          failed = true;
          setState(errorWhisperState(
            error instanceof Error ? error.message : 'The model could not be prepared.',
          ));
        }
      } finally {
        preparing = false;
        // A background release that landed mid-attempt is owed a re-prepare
        // regardless of how THIS attempt turned out — the model may have just
        // been freed out from under it. Takes priority over pendingRetry,
        // which only re-fires after a failure.
        if (pendingForcedPrepare) {
          pendingForcedPrepare = false;
          // This fresh attempt supersedes any retry the overlap also queued —
          // an unrelated stale pendingRetry must not survive into it and fire
          // an extra, untriggered retry off of ITS outcome.
          pendingRetry = false;
          if (!cancelled) void prepareWhisper();
        } else if (pendingRetry) {
          // A restoration event that landed mid-attempt is owed a retry: the attempt it
          // overlapped has now failed, and no further transition is guaranteed to arrive.
          pendingRetry = false;
          retry();
        }
      }
    };

    const retry = () => {
      if (cancelled) return;
      // Remember events that arrive during preparation instead of dropping them —
      // otherwise a connectivity or foreground return that overlaps a failing attempt
      // leaves the hook stuck in error until a mic tap.
      if (preparing) {
        pendingRetry = true;
        return;
      }
      if (!failed || retryTimer !== null) return;
      // Let the mic tap reveal the failure before preparation clears it; coalesce
      // manual, foreground and connectivity events into a single retry.
      retryTimer = setTimeout(() => {
        retryTimer = null;
        void prepareWhisper();
      }, 0);
    };
    retryRef.current = retry;
    let connected: boolean | undefined;
    let connectionType: string | undefined;
    // Guarded load: a build without the ExpoNetwork native module must degrade to
    // "no connectivity events", not crash the route at import (see services/expoNetwork).
    const networkModule = loadExpoNetwork();
    const network = networkModule?.addNetworkStateListener((state: NetworkStateLike) => {
      // Shared predicate: an unknown isConnected/reachability reading counts as online,
      // so a failed preparation cannot miss a transition reported with null fields.
      const online = isOnline(state);
      if (online && (!connected || state.type !== connectionType)) retry();
      connectionType = state.type;
      connected = online;
    });
    let lastAppState = (AppState.currentState as AppStateStatus);
    // Whisper's ~148MB native context is warmed eagerly (below) and, left alone,
    // held for the app's entire process lifetime (GOO-682: OS watchdog RAM
    // termination). Free it whenever the app leaves the foreground for real —
    // gated the same way appStateAutoStopAction gates ending a recording, but
    // with its own (non-zero on every platform) grace window: unlike ending a
    // recording, freeing memory has no safety reason to react to a brief,
    // common interruption (a permission dialog, Control Center, an incoming
    // call) on EITHER platform — see whisperReleaseAction's doc comment. On
    // return to foreground, force a re-prepare regardless of whether the LAST
    // prepare had succeeded (retry() alone only re-fires after a failure).
    const RELEASE_GRACE_MS = 1500;
    let modelReleased = false;
    let releaseTimer: ReturnType<typeof setTimeout> | null = null;
    // Nothing else re-signals "the transcription just finished" or "the initial
    // warm-up just finished" to this hook, so a release that finds either one
    // still busy must poll rather than give up — a give-up here (in-flight right
    // after the user stops recording and backgrounds, or backgrounded during
    // first-run download/init) is the OS-watchdog termination this exists to fix.
    // isContextInitializing() covers warm-up started by ANY caller (onboarding,
    // Settings), not just this hook's own `preparing`, which only reflects
    // calls this hook itself made. modelReleased is set after releaseWhisper()
    // is attempted (it is a safe no-op if nothing was loaded yet) — see the
    // cleanup below for why "attempted, when safe" rather than "confirmed".
    const RELEASE_RETRY_MS = 5000;
    const doRelease = () => {
      if (preparing || isContextInitializing() || isTranscriptionInFlight()) {
        releaseTimer = setTimeout(doRelease, RELEASE_RETRY_MS);
        return;
      }
      releaseTimer = null;
      releaseWhisper();
      modelReleased = true;
    };
    const appState = AppState.addEventListener('change', next => {
      if (next === 'active' && lastAppState !== 'active') {
        if (modelReleased) {
          modelReleased = false;
          // A prepare already running (e.g. the initial one), OR one already
          // scheduled to run via retryTimer (a network reconnect can fire in
          // the same tick as this event, before its own 0ms timer executes),
          // owns the shared preparing/failed flags; queue this instead of
          // racing it with a second concurrent prepareWhisper() call.
          if (preparing || retryTimer !== null) {
            pendingForcedPrepare = true;
          } else if (!cancelled) {
            void prepareWhisper();
          }
        } else {
          retry();
        }
      }
      // RELEASE_GRACE_MS is always > 0, so whisperReleaseAction only ever
      // returns 'cancel' | 'arm' | 'none' here — 'release' (its immediate,
      // zero-grace path) is exercised directly by that function's own tests.
      const action = whisperReleaseAction(lastAppState, next, releaseTimer !== null, RELEASE_GRACE_MS);
      if (action === 'cancel' && releaseTimer !== null) {
        clearTimeout(releaseTimer);
        releaseTimer = null;
      } else if (action === 'arm') {
        releaseTimer = setTimeout(doRelease, RELEASE_GRACE_MS);
      }
      lastAppState = next;
    });
    void prepareWhisper();
    return () => {
      cancelled = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
      if (releaseTimer !== null) clearTimeout(releaseTimer);
      network?.remove();
      appState.remove();
      retryRef.current = () => {};
      // AppLockGate wraps RecordingProvider (and so this hook) specifically to
      // unmount it on the SAME background/inactive transition this hook's own
      // release timer arms on — for any user with App Lock on, that unmount
      // always wins the race and clears the timer before it can ever fire, so
      // relying on it alone would silently never release for that segment.
      // There is no later poll to fall back on once this closure is gone, so
      // release now, best-effort, if nothing is unsafe to interrupt.
      if (!modelReleased && !preparing && !isContextInitializing() && !isTranscriptionInFlight()) {
        releaseWhisper();
      }
    };
  }, [enabled]);

  const retry = useCallback(() => {
    retryRef.current();
  }, []);

  return { state, retry };
}
