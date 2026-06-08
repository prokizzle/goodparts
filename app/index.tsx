import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { hasCompletedOnboarding } from '../src/services/onboardingState';

export default function IndexRoute() {
  const [target, setTarget] = useState<'onboarding' | 'journal' | null>(null);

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

  if (!target) return null;
  return <Redirect href={target === 'journal' ? '/journal' : '/onboarding'} />;
}
