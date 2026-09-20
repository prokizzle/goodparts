import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Sentry from '@sentry/react-native';
import { toError } from '../utils/errors';
import { loadExpoNetwork } from '../services/expoNetwork';
import { isOnline, type NetworkStateLike } from '../services/network';
import { isWhisperModelDownloaded, prefetchWhisperModel } from '../services/recording';
import {
  initialWhisperPrepState,
  downloadedWhisperState,
  readyWhisperState,
  errorWhisperState,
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
        // A restoration event that landed mid-attempt is owed a retry: the attempt it
        // overlapped has now failed, and no further transition is guaranteed to arrive.
        if (pendingRetry) {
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
    let lastAppState = AppState.currentState;
    const appState = AppState.addEventListener('change', next => {
      if (next === 'active' && lastAppState !== 'active') retry();
      lastAppState = next;
    });
    void prepareWhisper();
    return () => {
      cancelled = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
      network?.remove();
      appState.remove();
      retryRef.current = () => {};
    };
  }, [enabled]);

  const retry = useCallback(() => {
    retryRef.current();
  }, []);

  return { state, retry };
}
