export type WhisperPrepPhase = 'idle' | 'checking' | 'downloading' | 'initializing' | 'ready' | 'error';

export interface WhisperPrepState {
  phase: WhisperPrepPhase;
  progress: number;
  error?: string;
}

/** Returns the initial prep state based on whether the hook is enabled. */
export function initialWhisperPrepState(enabled: boolean): WhisperPrepState {
  return {
    phase: enabled ? 'checking' : 'idle',
    progress: 0,
  };
}

/** Returns the next state when already downloaded — skip to initializing. */
export function downloadedWhisperState(): WhisperPrepState {
  return { phase: 'initializing', progress: 1 };
}

/** Returns the next state after prep completes successfully. */
export function readyWhisperState(): WhisperPrepState {
  return { phase: 'ready', progress: 1 };
}

/** Returns an error state with the given message. */
export function errorWhisperState(message: string): WhisperPrepState {
  return { phase: 'error', progress: 0, error: message };
}
