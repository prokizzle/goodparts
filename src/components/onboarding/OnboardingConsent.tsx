import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { InlineError } from '../primitives/InlineError';
import { ConsentToggleRow } from '../consent/ConsentToggleRow';
import { grantAnalyticsConsent, pendingAnalyticsIntent } from '../../services/analyticsConsentActions';
import { analyticsConsentState } from '../../services/analyticsConsent';
import { UNBOUND } from '../../services/analyticsIntentState';
import { loadTranscriptionPreference, saveCloudChoiceWithConsent } from '../../services/transcriptionPreference';
import { cloudConsentFor } from '../../services/transcriptionPreferenceState';
import { useJournalStore } from '../../store/journalStore';
import { STEP_COPY } from './onboardingCopy';
import { makeOnboardingStyles, ONBOARDING_CTA_HEIGHT } from './onboardingStyles';

interface OnboardingConsentProps {
  /** Advance to the next onboarding step once the answers are recorded. */
  onNext: () => void;
}

interface ConsentDraft {
  collection: boolean;
  analytics: boolean;
}

export const ONBOARDING_ALLOW_BOTH_LABEL = 'Allow both';
/** Under a switch whose grant is already recorded (Back from a later step): held on. */
export const ONBOARDING_IN_FORCE_CAPTION = 'On. You can turn this off in Settings › Privacy & data.';
const NOTHING_IN_FORCE: ConsentDraft = { collection: false, analytics: false };

/**
 * What this account has already granted, read when the card mounts: the step remounts on Back
 * from a later step, after its answer was recorded. Unreadable reads as nothing in force, so the
 * card is never stuck; recording again is harmless.
 */
async function grantsInForce(uid: string | null): Promise<ConsentDraft> {
  const [collection, analytics] = await Promise.all([
    loadTranscriptionPreference().then(
      (pref) => cloudConsentFor(pref, uid) !== null,
      () => false,
    ),
    pendingAnalyticsIntent(uid ?? UNBOUND).then(
      (intent) => analyticsConsentState() === 'granted' || intent?.kind === 'grant',
      () => analyticsConsentState() === 'granted',
    ),
  ]);
  return { collection, analytics };
}
const SAVE_FAILED_MESSAGE = 'Couldn’t save your choice. Please try again.';

const copy = STEP_COPY[3];

/**
 * The onboarding consent card (GOO-918): one card, two toggles, both off until the person turns
 * them on (opt-in). It replaced the transcription step, which existed only to ask cloud consent
 * while on-device transcription is not selectable (the engine choice stays in Settings ›
 * Transcription), and the analytics step (GOO-969).
 *
 * The toggles are a draft: nothing is recorded until an answer button.
 * - Allow both: turns both on and records both grants.
 * - Continue: records only what is on, possibly nothing.
 * Collection is the onboarding grant as before: the cloud engine and its consent in one write
 * (saveCloudChoiceWithConsent, channel app_onboarding). A failed write keeps the step with a Retry,
 * because moving on would leave the person believing they had allowed it; analytics is recorded
 * only after collection is stored. Analytics (grantAnalyticsConsent, app_onboarding) never blocks:
 * a grant that cannot reach the server stays queued for the next sync.
 *
 * Back from a later step remounts the card. A grant already in force shows on and is held, with a
 * caption pointing at Settings › Privacy & data, where turning it off is a real revoke (for
 * collection, a withdrawal). The card never re-records it, and an off switch here can never look
 * like it undid a recorded grant.
 */
export function OnboardingConsent({ onNext }: OnboardingConsentProps) {
  const { colors, type } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  const [draft, setDraft] = useState<ConsentDraft>({ collection: false, analytics: false });
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [inForce, setInForce] = useState<ConsentDraft>(NOTHING_IN_FORCE);
  // Read synchronously, so a second tap before the re-render cannot record twice.
  const savingRef = useRef(false);
  // Back or Skip unmounts the step mid-save; the result must not then advance from elsewhere.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    void grantsInForce(useJournalStore.getState().uid).then((found) => {
      if (!mounted.current) return;
      setInForce(found);
      setDraft((d) => ({ collection: d.collection || found.collection, analytics: d.analytics || found.analytics }));
    });
    return () => {
      mounted.current = false;
    };
  }, []);

  const record = async (answer: ConsentDraft) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveFailed(false);
    const uid = useJournalStore.getState().uid;
    const collectionSaved =
      answer.collection && !inForce.collection
        ? await saveCloudChoiceWithConsent(uid, Date.now(), 'app_onboarding')
        : true;
    if (collectionSaved && answer.analytics && !inForce.analytics) await grantAnalyticsConsent(uid, 'app_onboarding');
    savingRef.current = false;
    if (!mounted.current) return;
    setSaving(false);
    if (collectionSaved) onNext();
    else setSaveFailed(true);
  };

  const allowBoth = () => {
    if (savingRef.current) return;
    const both = { collection: true, analytics: true };
    setDraft(both);
    void record(both);
  };

  const set = (key: keyof ConsentDraft) => (next: boolean) => {
    if (inForce[key]) return;
    setDraft((d) => ({ ...d, [key]: next }));
  };

  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text accessibilityRole="header" style={[type.display, base.headline, { fontSize: 26 }]}>
        {copy.headline}
      </Text>
      <Text style={[type.subheadline, base.subCopy]}>{copy.subCopy}</Text>

      <View style={[styles.card, { backgroundColor: colors.surfaceCard, borderColor: colors.hairline }]}>
        <ConsentToggleRow
          kind="collection"
          value={draft.collection}
          onValueChange={set('collection')}
          disabled={saving || inForce.collection}
          caption={inForce.collection ? ONBOARDING_IN_FORCE_CAPTION : null}
        />
        <View style={[styles.divider, { backgroundColor: colors.hairline }]} />
        <ConsentToggleRow
          kind="analytics"
          value={draft.analytics}
          onValueChange={set('analytics')}
          disabled={saving || inForce.analytics}
          caption={inForce.analytics ? ONBOARDING_IN_FORCE_CAPTION : null}
        />
      </View>

      {saveFailed ? (
        <InlineError message={SAVE_FAILED_MESSAGE} onRetry={() => void record(draft)} style={styles.error} />
      ) : null}

      <TouchableOpacity
        style={base.cta}
        onPress={allowBoth}
        disabled={saving}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityState={{ disabled: saving, busy: saving }}
      >
        <Text style={base.ctaText}>{ONBOARDING_ALLOW_BOTH_LABEL}</Text>
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.secondary, { borderColor: colors.primary }]}
        onPress={() => void record(draft)}
        disabled={saving}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ disabled: saving }}
      >
        <Text style={[type.headline, { color: colors.primary }]}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: Spacing.xxl,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.lg,
    borderWidth: 1,
  },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: Spacing.sm },
  error: { marginTop: Spacing.lg },
  secondary: {
    marginTop: Spacing.md,
    minHeight: ONBOARDING_CTA_HEIGHT,
    borderRadius: Radius.xl,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
