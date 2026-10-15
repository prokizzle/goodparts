import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { hasCompletedOnboarding } from '../src/services/onboardingState';
import { SplashScreen } from '../src/components/SplashScreen';
import { takeLaunchSplashMs } from '../src/services/launchSplash';

// The animated splash is held at launch so the moment is seen, even though the onboarding check
// resolves near-instantly. Redirect happens once BOTH the destination is known and the hold has
// elapsed. Only the first showing in a process holds it: App lock's unlock remounts the Stack here
// to check onboarding again (GOO-1108).

export default function IndexRoute() {
  const [target, setTarget] = useState<'onboarding' | 'journal' | null>(null);
  const [holdMs] = useState(takeLaunchSplashMs);
  const [minElapsed, setMinElapsed] = useState(holdMs === 0);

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
    }, holdMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [holdMs]);

  if (!target || !minElapsed) return <SplashScreen />;
  return <Redirect href={target === 'journal' ? '/journal' : '/onboarding'} />;
}
