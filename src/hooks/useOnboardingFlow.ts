// Coverage excluded: hook composes React state + services (useEffect, useCallback, router).
// Pure logic (step navigation, copy) is tested in onboardingCopy.test.ts and
// onboardingNavigation.test.ts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { markOnboardingComplete } from '../services/onboardingState';
import { saveOnboardingProfile } from '../services/onboardingProfile';
import type { FocusKey } from '../components/journal/promptGenerator';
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
  /** Capture the step-4 archetype seed (null = "someone else") and advance. */
  selectFirstPart: (firstPart: string | null) => void;
  /** Capture the focus seed and finish onboarding (persists both answers). */
  completeWithFocus: (focus: FocusKey) => void;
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

  // The two onboarding answers, held in a ref so finishOnboarding reads the latest
  // values whether it fires synchronously (whisper already ready) or is deferred
  // to the effect below (whisper still preparing). These seed the first prompts
  // only — firstPart NEVER becomes a real IFS part.
  const answersRef = useRef<{ firstPart: string | null; focus: FocusKey | null }>({
    firstPart: null,
    focus: null,
  });

  const finishOnboarding = useCallback(() => {
    // Single write of both answers before marking onboarding complete. Best-effort:
    // a failed persist must never block finishing onboarding.
    saveOnboardingProfile({ ...answersRef.current, seededAt: null })
      .catch(() => {})
      .finally(() => {
        markOnboardingComplete()
          .catch(() => {})
          .finally(() => {
            if (onComplete) onComplete();
            else router.replace('/journal');
          });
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

  const selectFirstPart = useCallback((firstPart: string | null) => {
    answersRef.current.firstPart = firstPart;
    advance();
  }, [advance]);

  const completeWithFocus = useCallback((focus: FocusKey) => {
    answersRef.current.focus = focus;
    handleComplete();
  }, [handleComplete]);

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
    actions: { advance, selectFirstPart, completeWithFocus, skip: handleComplete, goBack, retryWhisperPrep },
  };
}
