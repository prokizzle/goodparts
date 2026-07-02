import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme/ThemeContext';
import { WhisperModelLoadingScreen } from '../src/components/WhisperModelLoadingScreen';
import { useOnboardingFlow } from '../src/hooks/useOnboardingFlow';
import { OnboardingStepShell } from '../src/components/onboarding/OnboardingStepShell';
import { OnboardingWelcome } from '../src/components/onboarding/OnboardingWelcome';
import { OnboardingIFSIntro } from '../src/components/onboarding/OnboardingIFSIntro';
import { OnboardingHowItWorks } from '../src/components/onboarding/OnboardingHowItWorks';
import { OnboardingPermissions } from '../src/components/onboarding/OnboardingPermissions';
import { OnboardingFirstPart } from '../src/components/onboarding/OnboardingFirstPart';
import { OnboardingFocus } from '../src/components/onboarding/OnboardingFocus';

interface OnboardingProps { onComplete?: () => void }

export default function OnboardingScreen({ onComplete }: OnboardingProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { state, actions } = useOnboardingFlow(onComplete);
  const { step, completionRequested, whisperPhase, whisperProgress, whisperError } = state;
  const { advance, selectFirstPart, completeWithFocus, skip, goBack, retryWhisperPrep } = actions;

  if (completionRequested && whisperPhase !== 'ready' && whisperPhase !== 'idle') {
    return (
      <WhisperModelLoadingScreen
        phase={whisperPhase}
        progress={whisperProgress}
        error={whisperError}
        onRetry={retryWhisperPrep}
      />
    );
  }

  return (
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top }]}>
      <OnboardingStepShell step={step} onBack={goBack} onSkip={skip}>
        {step === 0 && <OnboardingWelcome onNext={advance} />}
        {step === 1 && <OnboardingIFSIntro onNext={advance} />}
        {step === 2 && <OnboardingHowItWorks onNext={advance} />}
        {step === 3 && <OnboardingPermissions onNext={advance} />}
        {step === 4 && <OnboardingFirstPart onComplete={selectFirstPart} />}
        {step === 5 && <OnboardingFocus onComplete={completeWithFocus} />}
      </OnboardingStepShell>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
