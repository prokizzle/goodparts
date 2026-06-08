import { useCallback, useEffect, useState } from 'react';
import * as Sentry from '@sentry/react-native';
import { isWhisperModelDownloaded, prefetchWhisperModel } from '../services/recording';

export type WhisperPrepPhase = 'idle' | 'checking' | 'downloading' | 'initializing' | 'ready' | 'error';

export type WhisperPrepState = {
  phase: WhisperPrepPhase;
  progress: number;
  error?: string;
};

export function useWhisperModelPreparation(enabled: boolean) {
  const [state, setState] = useState<WhisperPrepState>({
    phase: enabled ? 'checking' : 'idle',
    progress: 0,
  });
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setState({ phase: 'idle', progress: 0 });
      return;
    }

    let cancelled = false;
    const prepareWhisper = async () => {
      setState({ phase: 'checking', progress: 0 });
      try {
        const downloaded = await isWhisperModelDownloaded();
        if (cancelled) return;
        setState({
          phase: downloaded ? 'initializing' : 'downloading',
          progress: downloaded ? 1 : 0,
        });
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
        if (!cancelled) setState({ phase: 'ready', progress: 1 });
      } catch (error) {
        Sentry.captureException(error, {
          tags: {
            module: 'whisper',
            phase: 'prep',
            operation: 'model_download',
            flow: 'whisperPrep',
          },
        });
        if (!cancelled) {
          setState({
            phase: 'error',
            progress: 0,
            error: error instanceof Error ? error.message : 'The model could not be prepared.',
          });
        }
      }
    };

    prepareWhisper();
    return () => {
      cancelled = true;
    };
  }, [enabled, retryToken]);

  const retry = useCallback(() => {
    setRetryToken((value) => value + 1);
  }, []);

  return { state, retry };
}
