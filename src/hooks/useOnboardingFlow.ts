// Coverage excluded: hook composes React state + services (useEffect, useCallback, router).
// Pure logic (step navigation, copy) is tested in onboardingCopy.test.ts and
// onboardingNavigation.test.ts.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useRouter } from 'expo-router';
import { markOnboardingComplete } from '../services/onboardingState';
import { trackOnboardingCompleted } from '../services/funnelMetrics';
import {
  trackOnboardingExited,
  trackOnboardingSkipped,
  trackOnboardingStepCompleted,
  trackOnboardingStepViewed,
} from '../services/onboardingMetrics';
import { saveOnboardingProfile } from '../services/onboardingProfile';
import { clearOnboardingProgress, loadOnboardingProgress, saveOnboardingProgress } from '../services/onboardingProgress';
import { prefetchWhisperModel } from '../services/recording';
import { activeTranscriberId } from '../services/transcription/registry';
import type { FocusKey } from '../components/journal/promptGenerator';
import { shouldComplete, nextStep, prevStep, stepKeyAt, isLastStep } from '../components/onboarding/onboardingNavigation';
import { TOTAL_ONBOARDING_STEPS } from '../components/onboarding/onboardingCopy';
import { useJournalStore } from '../store/journalStore';
import { seedWhenLoaded } from '../store/onboardingSeedTrigger';

export interface OnboardingFlowState {
  /** False until the saved progress is read; the screen shows no step before then (GOO-1108). */
  ready: boolean;
  step: number;
  firstPart: string | null;
  focus: FocusKey | null;
}

export interface OnboardingFlowActions {
  advance: () => void;
  /** Capture the first-part archetype seed (null = "someone else") and advance. */
  selectFirstPart: (firstPart: string | null) => void;
  /** Capture the focus seed and advance to the first-recording bridge. */
  selectFocus: (focus: FocusKey) => void;
  /** Finish onboarding and open the chosen starter question, by its generated-prompt id (GOO-1109). */
  startFirstPrompt: (questionId: string) => void;
  /** Finish onboarding and open Home without starting a recording. */
  exploreJournal: () => void;
  /** Finish onboarding and open Bring in past writing: a no-microphone seed (GOO-621, GOO-784). */
  importPastWriting: () => void;
  /**
   * The top bar's Skip, or Done on the last step. Shown only after both consent cards
   * (canSkip, GOO-1102), so it never ends onboarding before they are answered.
   */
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
  // The step on screen, or the one a move already asked for: read by the background listener, and
  // by advance and goBack, so a second tap before the re-render moves nothing (GOO-1102).
  const stepRef = useRef(step);
  const [ready, setReady] = useState(false);

  // GOO-1102: where onboarding stops. Each event is sent only with analytics consent (trackFunnel),
  // so it is dropped until the analytics card is answered Allow. Viewed on every showing of a step,
  // Back included; exited each time the app goes to the background on a step.
  useEffect(() => {
    stepRef.current = step;
    if (ready) trackOnboardingStepViewed(stepKeyAt(step));
  }, [step, ready]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background') trackOnboardingExited(stepKeyAt(stepRef.current));
    });
    return () => subscription.remove();
  }, []);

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
  const answersRef = useRef<{ firstPart: string | null; focus: FocusKey | null; firstQuestionId?: string }>({
    firstPart: null,
    focus: null,
  });

  // GOO-1108: resume where this onboarding was. App lock unmounts every screen while locked, so
  // unlocking mounted onboarding afresh at Welcome. Kept on the device only (onboardingProgress).
  useEffect(() => {
    let active = true;
    void loadOnboardingProgress().then((saved) => {
      if (!active) return;
      if (saved) {
        answersRef.current = { firstPart: saved.firstPart, focus: saved.focus };
        setAnswers({ firstPart: saved.firstPart, focus: saved.focus });
        stepRef.current = saved.step;
        setStep(saved.step);
      }
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveOnboardingProgress({ step, ...answers }).catch(() => {});
  }, [ready, step, answers]);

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
            // Finished: the next onboarding, after a deletion, starts at Welcome.
            clearOnboardingProgress().catch(() => {});
          })
          .catch(() => {})
          .finally(() => {
            if (onComplete) onComplete();
            else router.replace(destination);
          });
      });
  }, [onComplete, router]);

  const advance = useCallback(() => {
    // A second call from the same step before the re-render (a double tap on Begin or Continue)
    // would skip a step, such as the cloud card: only the step on screen moves on.
    if (stepRef.current !== step) return;
    trackOnboardingStepCompleted(stepKeyAt(step));
    // The same steps in every build (GOO-918; see app/onboarding.tsx).
    if (shouldComplete(step, TOTAL_ONBOARDING_STEPS)) {
      finishOnboarding();
      return;
    }
    const next = nextStep(step, TOTAL_ONBOARDING_STEPS);
    stepRef.current = next;
    setStep(next);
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
    if (stepRef.current !== step) return;
    const previous = prevStep(step);
    stepRef.current = previous;
    setStep(previous);
  }, [step]);

  // The last step's three ways out each complete it.
  const finishFromLastStep = useCallback((destination: '/journal' | '/prompt/daily' | '/import') => {
    trackOnboardingStepCompleted(stepKeyAt(step));
    finishOnboarding(destination);
  }, [step, finishOnboarding]);
  // The chosen question is saved with the answers, and Home's daily slot holds it (GOO-1109).
  const startFirstPrompt = useCallback((questionId: string) => {
    answersRef.current = { ...answersRef.current, firstQuestionId: questionId };
    finishFromLastStep('/prompt/daily');
  }, [finishFromLastStep]);
  const exploreJournal = useCallback(() => finishFromLastStep('/journal'), [finishFromLastStep]);
  const importPastWriting = useCallback(() => finishFromLastStep('/import'), [finishFromLastStep]);

  // Done on the last step completes it; Skip anywhere earlier ends onboarding there.
  const skip = useCallback(() => {
    if (isLastStep(step)) {
      exploreJournal();
      return;
    }
    trackOnboardingSkipped(stepKeyAt(step));
    finishOnboarding('/journal');
  }, [step, exploreJournal, finishOnboarding]);

  return {
    state: { ready, step, ...answers },
    actions: {
      advance,
      selectFirstPart,
      selectFocus,
      startFirstPrompt,
      exploreJournal,
      importPastWriting,
      skip,
      goBack,
    },
  };
}
