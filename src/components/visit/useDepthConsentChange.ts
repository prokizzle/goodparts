import { useCallback, useEffect, useState } from 'react';
import type { DepthConsentStatus } from '../../data/depthConsent';
import { subscribeDepthConsentChanged, type DepthConsentChange } from '../../data/depthConsentChanged';

export interface HeardDepthConsentChange {
  /** The last consent the part's go-deeper row wrote for this part, or null when it wrote none. */
  status: DepthConsentStatus | null;
  /** Forgets it, for an account change: the consent read again after one is newer. */
  clear: () => void;
}

/**
 * The go-deeper changes the Visit's entry and screen hear for one part (GOO-609). Each reads the
 * consent once, and the part's go-deeper row writes after that read, so its answer arrives here
 * (depthConsentChanged) rather than through a reload.
 */
export function useDepthConsentChange(partId: string): HeardDepthConsentChange {
  const [change, setChange] = useState<DepthConsentChange | null>(null);
  useEffect(
    () =>
      subscribeDepthConsentChanged((next) => {
        if (next.partId === partId) setChange(next);
      }),
    [partId],
  );
  const clear = useCallback(() => setChange(null), []);
  // A change heard before the part id changed stays with the part it was for.
  return { status: change !== null && change.partId === partId ? change.status : null, clear };
}
