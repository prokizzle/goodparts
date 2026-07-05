import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { hasCompletedOnboarding } from '../src/services/onboardingState';
import { SplashScreen } from '../src/components/SplashScreen';

// Hold the animated splash for at least this long so the launch moment is seen,
// even though the onboarding check resolves near-instantly. Redirect happens once
// BOTH the destination is known and the minimum has elapsed.
const MIN_SPLASH_MS = 1400;

export default function IndexRoute() {
  const [target, setTarget] = useState<'onboarding' | 'journal' | null>(null);
  const [minElapsed, setMinElapsed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    hasCompletedOnboarding()
      .then((completed) => {
        if (!cancelled) setTarget(completed ? 'journal' : 'onboarding');
      })
      .catch(() => {
        if (!cancelled) setTarget('onboarding');
      });
    const timer = setTimeout(() => {
      if (!cancelled) setMinElapsed(true);
    }, MIN_SPLASH_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  if (!target || !minElapsed) return <SplashScreen />;
  return <Redirect href={target === 'journal' ? '/journal' : '/onboarding'} />;
}
