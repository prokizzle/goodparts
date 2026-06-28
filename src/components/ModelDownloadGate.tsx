import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { isWhisperModelDownloaded } from '../services/recording';
import { useWhisperModelPreparation } from '../hooks/useWhisperModelPreparation';
import { WhisperModelLoadingScreen } from './WhisperModelLoadingScreen';
import { useTheme } from '../theme/ThemeContext';

// Full-screen "Setting up for the first time" cover (download + progress + retry)
// shown when the on-device Whisper model isn't present yet — first launch, fresh
// install, or a download that didn't finish during onboarding. Returning users
// (model already cached) pass straight through; the model warms lazily on their
// first transcription.
export function ModelDownloadGate({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    isWhisperModelDownloaded()
      .then((downloaded) => {
        if (active) setNeedsSetup(!downloaded);
      })
      .catch(() => {
        // Can't check the cache — don't trap the user behind the cover; let the
        // app load and the lazy download path handle it.
        if (active) setNeedsSetup(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const { state, retry } = useWhisperModelPreparation(needsSetup === true);

  // Cache check still pending — hold on a themed blank rather than flashing the
  // app and then replacing it with the cover.
  if (needsSetup === null) {
    return <View style={{ flex: 1, backgroundColor: colors.background }} />;
  }

  if (needsSetup && state.phase !== 'ready') {
    // 'idle' only appears for the frame between the cache check resolving and the
    // prep effect starting — show it as 'checking' so the cover never blinks.
    const phase = state.phase === 'idle' ? 'checking' : state.phase;
    return (
      <WhisperModelLoadingScreen
        phase={phase}
        progress={state.progress}
        error={state.error}
        onRetry={retry}
      />
    );
  }

  return <>{children}</>;
}
