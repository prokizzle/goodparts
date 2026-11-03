import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { hasCompletedOnboarding } from '../src/services/onboardingState';
import { SplashScreen } from '../src/components/SplashScreen';
import { launchSplashHoldMs, takeFirstLaunchShowing } from '../src/services/launchSplash';
import { useReduceMotionLive } from '../src/hooks/useReduceMotionLive';

// The splash shows while the onboarding check resolves, which is near-instant. Only a first launch
// before onboarding holds it, so the moment is seen; a returning person and anyone with Reduce
// Motion on go straight through (goodparts-avw; launchSplashHoldMs). Only the first showing in a
// process can hold it: App lock's unlock remounts the Stack here to check onboarding again
// (GOO-1108).

export default function IndexRoute() {
  const [target, setTarget] = useState<'onboarding' | 'journal' | null>(null);
  const [firstShowing] = useState(takeFirstLaunchShowing);
  const reduceMotion = useReduceMotionLive();
  const [held, setHeld] = useState(false);

  useEffect(() => {
    let cancelled = false;
    hasCompletedOnboarding()
      .then((completed) => {
        if (!cancelled) setTarget(completed ? 'journal' : 'onboarding');
      })
      .catch(() => {
        if (!cancelled) setTarget('onboarding');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const holdMs = target
    ? launchSplashHoldMs({ firstShowing, onboardingComplete: target === 'journal', reduceMotion })
    : null;

  useEffect(() => {
    if (!holdMs) return;
    const timer = setTimeout(() => setHeld(true), holdMs);
    return () => clearTimeout(timer);
  }, [holdMs]);

  if (holdMs === null || (holdMs > 0 && !held)) return <SplashScreen />;
  return <Redirect href={target === 'journal' ? '/journal' : '/onboarding'} />;
}
