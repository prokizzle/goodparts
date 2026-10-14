import { useCallback, useEffect, useRef, useState } from 'react';
import { onAnalyticsLedgerApplied } from '../../services/analyticsConsent';
import {
  analyticsClaimAskFor,
  analyticsRegrantAskFor,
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
 * It also asks once after a new analytics text (GOO-1102, decision 039): the gate counts only a
 * grant of the text this build shows, so an account whose live grant is of an earlier text is asked
 * for the new one. Allow records it; Not now (or a dismissal) revokes the earlier grant, which no
 * longer counts anyway, so the ask is settled for the account everywhere.
 *
 * Mounted once, above every screen; it never asks while onboarding is still running, which asks
 * on its own step.
 */
type Ask = { readonly uid: string; readonly reason: 'claim' | 'regrant' };

async function askDue(): Promise<Ask | null> {
  const claim = await analyticsClaimAskFor();
  if (claim) return { uid: claim, reason: 'claim' };
  const regrant = await analyticsRegrantAskFor();
  return regrant ? { uid: regrant, reason: 'regrant' } : null;
}

export function AnalyticsClaimPrompt() {
  const [ask, setAsk] = useState<Ask | null>(null);
  const [busy, setBusy] = useState(false);
  const asking = useRef(false);

  const check = useCallback(async () => {
    if (asking.current) return;
    const due = await askDue();
    if (!due || asking.current || !(await hasCompletedOnboarding().catch(() => false))) return;
    asking.current = true;
    setAsk(due);
  }, []);

  useEffect(() => {
    void check();
    return onAnalyticsLedgerApplied(() => void check());
  }, [check]);

  const close = () => {
    asking.current = false;
    setAsk(null);
  };

  const answer = async (allow: boolean) => {
    if (!ask) return;
    const { uid } = ask;
    if (ask.reason === 'claim') await markAnalyticsClaimAsked(uid);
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
      visible={ask !== null}
      busy={busy}
      onAllow={() => void answer(true)}
      onNotNow={() => void answer(false)}
    />
  );
}
