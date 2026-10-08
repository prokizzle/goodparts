import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme/ThemeContext';
import { useOnboardingFlow } from '../src/hooks/useOnboardingFlow';
import { OnboardingStepShell } from '../src/components/onboarding/OnboardingStepShell';
import { OnboardingWelcome } from '../src/components/onboarding/OnboardingWelcome';
import { OnboardingIFSIntro } from '../src/components/onboarding/OnboardingIFSIntro';
import { OnboardingHowItWorks } from '../src/components/onboarding/OnboardingHowItWorks';
import { OnboardingTranscription } from '../src/components/onboarding/OnboardingTranscription';
import { OnboardingPermissions } from '../src/components/onboarding/OnboardingPermissions';
import { OnboardingAnalytics } from '../src/components/onboarding/OnboardingAnalytics';
import { OnboardingFirstPart } from '../src/components/onboarding/OnboardingFirstPart';
import { OnboardingFocus } from '../src/components/onboarding/OnboardingFocus';
import { OnboardingFirstRecording } from '../src/components/onboarding/OnboardingFirstRecording';
import { cloudTranscriptionEnabled } from '../src/services/transcription/registry';

interface OnboardingProps { onComplete?: () => void }

export default function OnboardingScreen({ onComplete }: OnboardingProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { state, actions } = useOnboardingFlow(onComplete);
  const { step } = state;
  const { advance, selectFirstPart, selectFocus, skip, goBack } = actions;

  // No model-download wall here anymore: onboarding completes immediately and the
  // voice model warms in the background (see useOnboardingFlow). A prep failure is
  // handled at the retry-able record affordance, never as an onboarding dead end.
  // The transcription engine-select step only appears once cloud transcription is
  // enabled; with the flag off the flow is one step shorter. The analytics ask (GOO-969)
  // follows permissions in both, and declining it never blocks.
  const steps = cloudTranscriptionEnabled()
    ? [
        <OnboardingWelcome onNext={advance} />,
        <OnboardingIFSIntro onNext={advance} />,
        <OnboardingHowItWorks onNext={advance} />,
        <OnboardingTranscription onNext={advance} />,
        <OnboardingPermissions onNext={advance} />,
        <OnboardingAnalytics onNext={advance} />,
        <OnboardingFirstPart onComplete={selectFirstPart} />,
        <OnboardingFocus onSelect={selectFocus} />,
        <OnboardingFirstRecording
          firstPart={state.firstPart}
          focus={state.focus}
          onStartFirstPrompt={actions.startFirstPrompt}
          onExploreFirst={actions.exploreJournal}
        />,
      ]
    : [
        <OnboardingWelcome onNext={advance} />,
        <OnboardingIFSIntro onNext={advance} />,
        <OnboardingHowItWorks onNext={advance} />,
        <OnboardingPermissions onNext={advance} />,
        <OnboardingAnalytics onNext={advance} />,
        <OnboardingFirstPart onComplete={selectFirstPart} />,
        <OnboardingFocus onSelect={selectFocus} />,
        <OnboardingFirstRecording
          firstPart={state.firstPart}
          focus={state.focus}
          onStartFirstPrompt={actions.startFirstPrompt}
          onExploreFirst={actions.exploreJournal}
        />,
      ];

  return (
    // Bottom inset as well as top: the steps fill this view to its bottom edge, and
    // nothing below it keeps their content clear of the home indicator.
    <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <OnboardingStepShell step={step} onBack={goBack} onSkip={skip}>
        {steps[step]}
      </OnboardingStepShell>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});
