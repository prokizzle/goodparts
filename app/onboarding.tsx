import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme/ThemeContext';
import { useOnboardingFlow } from '../src/hooks/useOnboardingFlow';
import { OnboardingStepShell } from '../src/components/onboarding/OnboardingStepShell';
import { OnboardingWelcome } from '../src/components/onboarding/OnboardingWelcome';
import { OnboardingIFSIntro } from '../src/components/onboarding/OnboardingIFSIntro';
import { OnboardingHowItWorks } from '../src/components/onboarding/OnboardingHowItWorks';
import { OnboardingCollectionConsent } from '../src/components/onboarding/OnboardingCollectionConsent';
import { OnboardingAnalyticsConsent } from '../src/components/onboarding/OnboardingAnalyticsConsent';
import { OnboardingPermissions } from '../src/components/onboarding/OnboardingPermissions';
import { OnboardingFirstPart } from '../src/components/onboarding/OnboardingFirstPart';
import { OnboardingFocus } from '../src/components/onboarding/OnboardingFocus';
import { OnboardingFirstRecording } from '../src/components/onboarding/OnboardingFirstRecording';

interface OnboardingProps { onComplete?: () => void }

export default function OnboardingScreen({ onComplete }: OnboardingProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { state, actions } = useOnboardingFlow(onComplete);
  const { step } = state;
  const { advance, selectFirstPart, selectFocus, skip, goBack } = actions;
  // Bring in past writing is the Day-Zero seed without a microphone (GOO-621).
  const importPast = actions.importPastWriting;

  // No model-download wall here anymore: onboarding completes immediately and the
  // voice model warms in the background (see useOnboardingFlow). A prep failure is
  // handled at the retry-able record affordance, never as an onboarding dead end.
  // Consent comes right after Welcome (GOO-1102), as two cards with equal Allow / Not now answers:
  // storing and analysing the journal in the cloud, then usage analytics. Skip appears only after
  // them, so no route through onboarding passes them by. Collection consent covers storing and
  // analysing the journal, not only cloud transcription, so it is asked in every build (GOO-918).
  // The order is ONBOARDING_STEP_KEYS (onboardingStepCopy.ts).
  const steps = [
    <OnboardingWelcome onNext={advance} />,
    <OnboardingCollectionConsent onNext={advance} />,
    <OnboardingAnalyticsConsent onNext={advance} />,
    <OnboardingIFSIntro onNext={advance} />,
    <OnboardingHowItWorks onNext={advance} />,
    <OnboardingPermissions onNext={advance} />,
    <OnboardingFirstPart onComplete={selectFirstPart} />,
    <OnboardingFocus onSelect={selectFocus} />,
    <OnboardingFirstRecording
      firstPart={state.firstPart}
      focus={state.focus}
      onStartFirstPrompt={actions.startFirstPrompt}
      onExploreFirst={actions.exploreJournal}
      onImportPast={importPast}
    />,
  ];

  // Nothing until the saved progress is read, so a resumed onboarding never flashes Welcome (GOO-1108).
  if (!state.ready) return <View style={[styles.root, { backgroundColor: colors.background }]} />;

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
