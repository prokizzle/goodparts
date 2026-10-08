import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { grantAnalyticsConsent } from '../../services/analyticsConsentActions';
import { useJournalStore } from '../../store/journalStore';
import { AnalyticsConsentChoice } from '../consent/AnalyticsConsentChoice';
import { STEP_COPY } from './onboardingCopy';
import { makeOnboardingStyles } from './onboardingStyles';

interface OnboardingAnalyticsProps {
  onNext: () => void;
}

const copy = STEP_COPY[5];

/**
 * The analytics ask (GOO-969), right after permissions. The signed disclosure and two equal
 * answers; declining never blocks onboarding.
 *
 * - Not now: moves on and records nothing. Analytics stays off; Settings can turn it on later.
 * - Allow: records the grant for the account signed in, then waits for the consent ledger to
 *   take it (bounded, analyticsConsentActions.ts), so it is in force before onboarding completes.
 *   A grant that cannot reach the server stays queued and is sent on the next sync; the step moves
 *   on either way and shows nothing that blocks.
 */
export function OnboardingAnalytics({ onNext }: OnboardingAnalyticsProps) {
  const { colors, type } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  const [saving, setSaving] = useState(false);
  // Read synchronously, so a second tap before the re-render cannot record twice.
  const savingRef = useRef(false);
  // Back or Skip unmounts the step mid-save; the result must not then advance from elsewhere.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const handleAllow = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    await grantAnalyticsConsent(useJournalStore.getState().uid, 'app_onboarding');
    savingRef.current = false;
    if (!mounted.current) return;
    setSaving(false);
    onNext();
  };

  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text accessibilityRole="header" style={[type.display, base.headline, { fontSize: 26 }]}>
        {copy.headline}
      </Text>
      <View style={styles.body}>
        <AnalyticsConsentChoice busy={saving} onAllow={() => void handleAllow()} onNotNow={onNext} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { marginTop: Spacing.lg },
});
