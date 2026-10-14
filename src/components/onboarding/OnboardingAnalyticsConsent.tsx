import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import { AnalyticsConsentChoice } from '../consent/AnalyticsConsentChoice';
import { InlineError } from '../primitives/InlineError';
import { CONSENT_SAVE_FAILED_MESSAGE } from '../consent/ConsentChoiceButtons';
import { ANALYTICS_SHEET_TITLE } from '../consent/AnalyticsConsentSheet';
import {
  declineAnalyticsConsent,
  grantAnalyticsConsent,
  pendingAnalyticsIntent,
} from '../../services/analyticsConsentActions';
import {
  analyticsConsentState,
  onAnalyticsConsentChange,
  onAnalyticsLedgerApplied,
} from '../../services/analyticsConsent';
import { UNBOUND } from '../../services/analyticsIntentState';
import { useJournalStore } from '../../store/journalStore';
import { stepCopyFor } from './onboardingCopy';
import { makeOnboardingStyles } from './onboardingStyles';
import { OnboardingConsentInForce } from './OnboardingConsentInForce';

interface OnboardingAnalyticsConsentProps {
  /** Advance to the next step once the answer is recorded. */
  onNext: () => void;
}

const copy = stepCopyFor('analytics_consent');

/**
 * This account's analytics grant: in force at the ledger, or answered on this device and still on
 * its way. Unreadable storage falls back to the ledger's answer.
 */
async function analyticsInForce(uid: string | null): Promise<boolean> {
  return pendingAnalyticsIntent(uid ?? UNBOUND).then(
    (intent) => analyticsConsentState() === 'granted' || intent?.kind === 'grant',
    () => analyticsConsentState() === 'granted',
  );
}

/**
 * The second onboarding consent card (GOO-1102): usage analytics, asked on its own and never
 * bundled with the cloud card before it. It shows the signed analytics disclosure word for word
 * (AnalyticsConsentChoice) with two equal answers and nothing preselected.
 *
 * - Allow records the grant (grantAnalyticsConsent, channel app_onboarding) and moves on once it is
 *   stored. A slow or failed send never blocks: it resolves true at its deadline with the grant
 *   queued for the next sync. It resolves false only when storage refused the grant, which is then
 *   lost: the card stays, with a Retry that grants again.
 * - Not now moves on once capture is stopped. It records nothing when nothing can be in force;
 *   a grant that may be (one the ledger has not answered about yet, an earlier text's, one still
 *   on its way) is revoked (declineAnalyticsConsent), so it never outlives the answer. When that
 *   cannot be stored the card stays, with a Retry: a grant left stored could be sent later.
 *
 * Back from a later step remounts the card; a grant already in force is held
 * (OnboardingConsentInForce), never recorded twice. The card shows no answer until it knows which
 * applies, and follows the ledger's later answers, so a grant read late still shows as held.
 */
export function OnboardingAnalyticsConsent({ onNext }: OnboardingAnalyticsConsentProps) {
  const { colors, type } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  // null until read: no answer is offered before the card knows whether one is already in force.
  const [inForce, setInForce] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  // The answer storage could not keep, offered again by the Retry line.
  const [failed, setFailed] = useState<'allow' | 'decline' | null>(null);
  const savingRef = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    // Each read is numbered, so a slow earlier one never overwrites a later answer.
    let latest = 0;
    const read = () => {
      const ticket = ++latest;
      void analyticsInForce(useJournalStore.getState().uid).then((found) => {
        if (mounted.current && ticket === latest) setInForce(found);
      });
    };
    read();
    const offState = onAnalyticsConsentChange(read);
    const offLedger = onAnalyticsLedgerApplied(read);
    return () => {
      mounted.current = false;
      offState();
      offLedger();
    };
  }, []);

  const allow = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setFailed(null);
    // False only when storage refused it; a timed-out send resolves true, still queued.
    const granted = await grantAnalyticsConsent(useJournalStore.getState().uid, 'app_onboarding');
    savingRef.current = false;
    if (!mounted.current) return;
    setSaving(false);
    if (granted) onNext();
    else setFailed('allow');
  };

  const notNow = async () => {
    if (savingRef.current) return;
    // Brief (a storage read): the ref holds off a second answer, and Allow is not shown as busy.
    savingRef.current = true;
    setFailed(null);
    const declined = await declineAnalyticsConsent(useJournalStore.getState().uid);
    savingRef.current = false;
    if (!mounted.current) return;
    if (declined) onNext();
    else setFailed('decline');
  };

  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text accessibilityRole="header" style={[type.title2, styles.title, { color: colors.textPrimary }]}>
        {ANALYTICS_SHEET_TITLE}
      </Text>
      {failed ? (
        <InlineError
          message={CONSENT_SAVE_FAILED_MESSAGE}
          onRetry={() => void (failed === 'allow' ? allow() : notNow())}
          style={styles.error}
        />
      ) : null}
      <View style={styles.body}>
        {inForce === null ? null : inForce ? (
          <OnboardingConsentInForce onContinue={onNext} />
        ) : (
          <AnalyticsConsentChoice busy={saving} onAllow={() => void allow()} onNotNow={() => void notNow()} />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  title: { marginTop: Spacing.sm },
  body: { marginTop: Spacing.md },
  error: { marginTop: Spacing.md },
});
