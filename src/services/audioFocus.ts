// GOO-500: JS face of the modules/audio-focus local Expo module (Android only).
//
// Coverage-excluded like the other native-touching services: everything testable
// lives in recordingTakeLifecycle.audioFocusStopAction; this file is platform/availability
// guards around the native calls. iOS never loads the module — the PCM stream's
// PlayAndRecord session already pauses other audio and handles interruptions.
import { Platform } from 'react-native';
import { requireNativeModule, type NativeModule } from 'expo-modules-core';
import * as Sentry from '@sentry/react-native';
import type { AudioFocusChangeType } from './recordingTakeLifecycle';

// SDK 57: native modules ARE event emitters — the events map types addListener.
declare class AudioFocusNativeModule extends NativeModule<{
  onAudioFocusChange: (event: { type: string }) => void;
}> {
  requestTransientFocus(): boolean;
  abandonFocus(): void;
  isDisplayInteractive(): boolean;
}

// Resolved lazily and at most once. requireNativeModule throws when the binary
// predates the module (Expo Go, an old dev client) — recording must keep working
// without focus handling there, so absence degrades to no-ops.
let cached: AudioFocusNativeModule | null | undefined;
function nativeModule(): AudioFocusNativeModule | null {
  if (Platform.OS !== 'android') return null;
  if (cached !== undefined) return cached;
  try {
    cached = requireNativeModule<AudioFocusNativeModule>('AudioFocus');
  } catch {
    cached = null;
  }
  return cached;
}

/**
 * Outcome of a focus request. 'unavailable' (iOS, Expo Go, a binary predating
 * the module) is NOT a denial — callers must not log or react to it as one.
 */
export type AudioFocusOutcome = 'granted' | 'denied' | 'unavailable';

/**
 * Request transient audio focus for a capture. A denial (or a missing module)
 * is non-fatal — the take records either way, other media just keeps playing.
 */
export function requestRecordingFocus(): AudioFocusOutcome {
  const module = nativeModule();
  if (!module) return 'unavailable';
  try {
    return module.requestTransientFocus() ? 'granted' : 'denied';
  } catch (e) {
    Sentry.captureException(e instanceof Error ? e : new Error(String(e)), {
      tags: { flow: 'audioFocusRequest' },
    });
    return 'unavailable';
  }
}

/** Abandon the transient focus taken for a capture. Best effort. */
export function abandonRecordingFocus(): void {
  const module = nativeModule();
  if (!module) return;
  try {
    module.abandonFocus();
  } catch (e) {
    Sentry.captureException(e instanceof Error ? e : new Error(String(e)), {
      tags: { flow: 'audioFocusAbandon' },
    });
  }
}

/** True when Android's display is on; unavailable binaries fail open. */
export function isDisplayInteractive(): boolean {
  const module = nativeModule();
  if (!module) return true;
  try {
    return module.isDisplayInteractive();
  } catch (e) {
    Sentry.captureException(e instanceof Error ? e : new Error(String(e)), {
      tags: { flow: 'displayInteractive' },
    });
    return true;
  }
}

/**
 * Subscribe to focus-change events for the duration of a take. Returns an
 * unsubscribe function (a no-op when the module is unavailable).
 */
export function subscribeAudioFocusChange(
  onChange: (type: AudioFocusChangeType | string) => void
): () => void {
  const module = nativeModule();
  if (!module) return () => {};
  try {
    const sub = module.addListener('onAudioFocusChange', (event) => {
      onChange(event?.type ?? 'unknown');
    });
    return () => {
      try {
        sub.remove();
      } catch {
        /* best effort */
      }
    };
  } catch (e) {
    Sentry.captureException(e instanceof Error ? e : new Error(String(e)), {
      tags: { flow: 'audioFocusSubscribe' },
    });
    return () => {};
  }
}
