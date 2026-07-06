import { useCallback, useEffect, useState } from 'react';
import * as Sentry from '@sentry/react-native';
import { toError } from '../utils/errors';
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
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setState(initialWhisperPrepState(false));
      return;
    }

    let cancelled = false;
    const prepareWhisper = async () => {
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
          setState(errorWhisperState(
            error instanceof Error ? error.message : 'The model could not be prepared.',
          ));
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
