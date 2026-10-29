import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { isResumeTransition } from '../services/funnelEventProps';
import { armColdStartAppOpened, trackAppResumed } from '../services/funnelMetrics';

/**
 * `app_opened` for the funnel (GOO-776): `cold_start` once per JS process, `resume` on each
 * return from the background. An `inactive` blip (Control Center, a system sheet) is not a resume.
 * Mounted once, in the root layout.
 */
export function useAppOpenedMetric(): void {
  useEffect(() => {
    const stopColdStart = armColdStartAppOpened();
    let previous: AppStateStatus = (AppState.currentState as AppStateStatus);
    const subscription = AppState.addEventListener('change', (next) => {
      if (isResumeTransition(previous, next)) trackAppResumed();
      previous = next;
    });
    return () => {
      stopColdStart();
      subscription.remove();
    };
  }, []);
}
