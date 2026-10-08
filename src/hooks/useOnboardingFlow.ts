// Coverage excluded: hook composes React state + services (useEffect, useCallback, router).
// Pure logic (step navigation, copy) is tested in onboardingCopy.test.ts and
// onboardingNavigation.test.ts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'expo-router';
import { markOnboardingComplete } from '../services/onboardingState';
import { trackOnboardingCompleted } from '../services/funnelMetrics';
import { saveOnboardingProfile } from '../services/onboardingProfile';
import { prefetchWhisperModel } from '../services/recording';
import { activeTranscriberId } from '../services/transcription/registry';
import type { FocusKey } from '../components/journal/promptGenerator';
import { shouldComplete, nextStep, prevStep } from '../components/onboarding/onboardingNavigation';
import { TOTAL_ONBOARDING_STEPS } from '../components/onboarding/onboardingCopy';
import { useJournalStore } from '../store/journalStore';
import { seedWhenLoaded } from '../store/onboardingSeedTrigger';

export interface OnboardingFlowState {
  step: number;
  firstPart: string | null;
  focus: FocusKey | null;
}

export interface OnboardingFlowActions {
  advance: () => void;
  /** Capture the step-4 archetype seed (null = "someone else") and advance. */
  selectFirstPart: (firstPart: string | null) => void;
  /** Capture the focus seed and advance to the first-recording bridge. */
  selectFocus: (focus: FocusKey) => void;
  /** Finish onboarding and open the first personalized prompt. */
  startFirstPrompt: () => void;
  /** Finish onboarding and open Home without starting a recording. */
  exploreJournal: () => void;
  /** Finish onboarding and open Bring in past writing: a no-microphone seed (GOO-621, GOO-784). */
  importPastWriting: () => void;
  skip: () => void;
  goBack: () => void;
}

export function useOnboardingFlow(onComplete?: () => void): {
  state: OnboardingFlowState;
  actions: OnboardingFlowActions;
} {
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<{ firstPart: string | null; focus: FocusKey | null }>({
    firstPart: null,
    focus: null,
  });
  const router = useRouter();

  // Warm the on-device voice model in the background the moment onboarding starts, so
  // it's usually ready by the time the user reaches the journal. NON-BLOCKING and
  // best-effort: finishing onboarding NEVER waits on this (the old flow hung the Done
  // tap until prep reached 'ready', trapping the user when the download failed — the
  // App-Review 2.1 dead end). Any failure now surfaces later at the retry-able record
  // affordance instead.
  useEffect(() => {
    // Only pre-warm the ~148 MB on-device model when the effective engine resolves to
    // whisper. Cloud flag OFF ⇒ always whisper ⇒ unchanged behavior. Cloud ON with no
    // explicit on-device choice yet ⇒ cloud is the default ⇒ skip the download; Settings ›
    // Transcription pre-warms if the user picks Private.
    if (activeTranscriberId() === 'whisperOnDevice') {
      prefetchWhisperModel().catch(() => {});
    }
  }, []);

  // The two onboarding answers, held in a ref so finishOnboarding reads the latest
  // values. These seed the first prompts only — firstPart NEVER becomes a real IFS part.
  const answersRef = useRef<{ firstPart: string | null; focus: FocusKey | null }>({
    firstPart: null,
    focus: null,
  });

  const finishOnboarding = useCallback((destination: '/journal' | '/prompt/daily' | '/import' = '/journal') => {
    // Single write of both answers before marking onboarding complete. Best-effort:
    // a failed persist must never block finishing onboarding.
    // Stamped with the account that gave these answers: the profile is one device-wide
    // record, so without it a later switch would let a different account seed its prompts
    // from them (GOO-556).
    saveOnboardingProfile({
      ...answersRef.current,
      seededAt: null,
      capturedForUid: useJournalStore.getState().uid,
    })
      .then(() => {
        // Bootstrap ran before these answers existed. Seed this launch too, but
        // never make finishing onboarding wait for the network — and never seed off a
        // load that is still in flight or has failed, which would read an empty entries
        // array for a returning user. If the load has not settled yet, this waits for it
        // rather than dropping the trigger: bootstrap will not run again (GOO-530).
        seedWhenLoaded({
          getState: () => useJournalStore.getState(),
          subscribe: (listener) => useJournalStore.subscribe(listener),
          seed: () => useJournalStore.getState().maybeSeedOnboardingPrompts(),
        });
      })
      .catch(() => {})
      .finally(() => {
        markOnboardingComplete()
          // Only once it is recorded, and once per install: a double tap on the last step finishes
          // twice, and the once-flag lets one of them through (GOO-776). Not awaited: leaving
          // onboarding never waits on analytics.
          .then(() => {
            void trackOnboardingCompleted();
          })
          .catch(() => {})
          .finally(() => {
            if (onComplete) onComplete();
            else router.replace(destination);
          });
      });
  }, [onComplete, router]);

  const advance = useCallback(() => {
    // The same steps in every build (GOO-918; see app/onboarding.tsx).
    if (shouldComplete(step, TOTAL_ONBOARDING_STEPS)) finishOnboarding();
    else setStep((s) => nextStep(s, TOTAL_ONBOARDING_STEPS));
  }, [step, finishOnboarding]);

  const selectFirstPart = useCallback((firstPart: string | null) => {
    answersRef.current.firstPart = firstPart;
    setAnswers((previous) => ({ ...previous, firstPart }));
    advance();
  }, [advance]);

  const selectFocus = useCallback((focus: FocusKey) => {
    answersRef.current.focus = focus;
    setAnswers((previous) => ({ ...previous, focus }));
    advance();
  }, [advance]);

  const goBack = useCallback(() => {
    setStep((s) => prevStep(s));
  }, []);

  const startFirstPrompt = useCallback(() => finishOnboarding('/prompt/daily'), [finishOnboarding]);
  const exploreJournal = useCallback(() => finishOnboarding('/journal'), [finishOnboarding]);
  const importPastWriting = useCallback(() => finishOnboarding('/import'), [finishOnboarding]);

  return {
    state: { step, ...answers },
    actions: {
      advance,
      selectFirstPart,
      selectFocus,
      startFirstPrompt,
      exploreJournal,
      importPastWriting,
      skip: exploreJournal,
      goBack,
    },
  };
}
