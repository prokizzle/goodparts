// Coverage excluded: hook composes React state + services (useEffect, useCallback, router).
// Pure logic (step navigation, copy) is tested in onboardingCopy.test.ts and
// onboardingNavigation.test.ts.
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { markOnboardingComplete } from '../services/onboardingState';
import { useWhisperModelPreparation } from './useWhisperModelPreparation';
import { WhisperPrepPhase } from './whisperPrepUtils';
import { shouldComplete, nextStep, prevStep } from '../components/onboarding/onboardingNavigation';
import { TOTAL_ONBOARDING_STEPS } from '../components/onboarding/onboardingCopy';

export interface OnboardingFlowState {
  step: number;
  completionRequested: boolean;
  whisperPhase: WhisperPrepPhase;
  whisperProgress: number;
  whisperError?: string;
}

export interface OnboardingFlowActions {
  advance: () => void;
  skip: () => void;
  goBack: () => void;
  retryWhisperPrep: () => void;
}

export function useOnboardingFlow(onComplete?: () => void): {
  state: OnboardingFlowState;
  actions: OnboardingFlowActions;
} {
  const [step, setStep] = useState(0);
  const [completionRequested, setCompletionRequested] = useState(false);
  const router = useRouter();
  const { state: whisperPrep, retry: retryWhisperPrep } = useWhisperModelPreparation(true);

  const finishOnboarding = useCallback(() => {
    markOnboardingComplete()
      .catch(() => {})
      .finally(() => {
        if (onComplete) onComplete();
        else router.replace('/journal');
      });
  }, [onComplete, router]);

  const handleComplete = useCallback(() => {
    if (whisperPrep.phase === 'ready') finishOnboarding();
    else setCompletionRequested(true);
  }, [whisperPrep.phase, finishOnboarding]);

  useEffect(() => {
    if (completionRequested && whisperPrep.phase === 'ready') finishOnboarding();
  }, [completionRequested, finishOnboarding, whisperPrep.phase]);

  const advance = useCallback(() => {
    if (shouldComplete(step, TOTAL_ONBOARDING_STEPS)) handleComplete();
    else setStep((s) => nextStep(s, TOTAL_ONBOARDING_STEPS));
  }, [step, handleComplete]);

  const goBack = useCallback(() => {
    setStep((s) => prevStep(s));
  }, []);

  return {
    state: {
      step,
      completionRequested,
      whisperPhase: whisperPrep.phase,
      whisperProgress: whisperPrep.progress,
      whisperError: whisperPrep.error,
    },
    actions: { advance, skip: handleComplete, goBack, retryWhisperPrep },
  };
}
