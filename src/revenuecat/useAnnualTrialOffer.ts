import { useEffect, useState } from 'react';
import Purchases from 'react-native-purchases';
import { readAnnualTrialOffer, type AnnualTrialOffer, type TrialProductLike } from './annualTrialOffer';

const checkEligibility = (ids: string[]) => Purchases.checkTrialOrIntroductoryPriceEligibility(ids);

/**
 * The annual trial this store account can start, or null while it is unknown (goodparts-7sf,
 * Android since goodparts-91h). Null until the store answers, so the paywall first shows today's
 * words and changes only to the trial once eligibility is confirmed (on Android, the product list
 * itself answers). An answer for an older product list is dropped.
 */
export function useAnnualTrialOffer(os: string, products: readonly TrialProductLike[]): AnnualTrialOffer | null {
  const [offer, setOffer] = useState<AnnualTrialOffer | null>(null);
  useEffect(() => {
    let current = true;
    setOffer(null);
    void readAnnualTrialOffer(os, products, checkEligibility).then((next) => {
      if (current) setOffer(next);
    });
    return () => {
      current = false;
    };
  }, [os, products]);
  return offer;
}
