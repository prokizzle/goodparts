import { useCallback, useEffect, useRef, useState } from 'react';
import { onAnalyticsLedgerApplied } from '../../services/analyticsConsent';
import {
  analyticsClaimAskFor,
  grantAnalyticsConsent,
  markAnalyticsClaimAsked,
  revokeAnalyticsConsent,
} from '../../services/analyticsConsentActions';
import { hasCompletedOnboarding } from '../../services/onboardingState';
import { AnalyticsConsentSheet } from './AnalyticsConsentSheet';

/**
 * The one ask after a claim (GOO-969). Signing in to an existing account carries the anonymous
 * journal's analytics grant across, and the gate never counts a carried grant (decision 034), so
 * the account is asked for itself: once, when its ledger is next read, never at every launch.
 * Either answer, or a dismissal, is remembered on the device before anything else happens. Not
 * now (or a dismissal) is also recorded for the account: revoke_consent('analytics') retires the
 * carried grant, so no other device, and no reinstall, asks the account again. The sheet closes at
 * once; the revoke goes through the ledger outbox like any other.
 *
 * Mounted once, above every screen; it never asks while onboarding is still running, which asks
 * on its own step.
 */
export function AnalyticsClaimPrompt() {
  const [uid, setUid] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const asking = useRef(false);

  const check = useCallback(async () => {
    if (asking.current) return;
    const due = await analyticsClaimAskFor();
    if (!due || asking.current || !(await hasCompletedOnboarding().catch(() => false))) return;
    asking.current = true;
    setUid(due);
  }, []);

  useEffect(() => {
    void check();
    return onAnalyticsLedgerApplied(() => void check());
  }, [check]);

  const close = () => {
    asking.current = false;
    setUid(null);
  };

  const answer = async (allow: boolean) => {
    if (!uid) return;
    await markAnalyticsClaimAsked(uid);
    if (!allow) {
      close();
      await revokeAnalyticsConsent(uid);
      return;
    }
    setBusy(true);
    await grantAnalyticsConsent(uid, 'app_settings');
    setBusy(false);
    close();
  };

  return (
    <AnalyticsConsentSheet
      visible={uid !== null}
      busy={busy}
      onAllow={() => void answer(true)}
      onNotNow={() => void answer(false)}
    />
  );
}
