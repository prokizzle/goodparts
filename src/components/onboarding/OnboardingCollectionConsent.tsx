import { useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import { InlineError } from '../primitives/InlineError';
import { CloudDisclosureNotice } from '../consent/CloudDisclosureNotice';
import { CloudDisclosureFullSheet } from '../consent/CloudDisclosureFull';
import { CONSENT_SAVE_FAILED_MESSAGE, ConsentChoiceButtons } from '../consent/ConsentChoiceButtons';
import { useCloudDisclosureSheet } from '../consent/useCloudDisclosureSheet';
import {
  loadTranscriptionPreference,
  onTranscriptionPreferenceLanded,
  saveCloudChoiceWithConsent,
} from '../../services/transcriptionPreference';
import { cloudConsentFor } from '../../services/transcriptionPreferenceState';
import { useJournalStore } from '../../store/journalStore';
import { stepCopyFor } from './onboardingCopy';
import { makeOnboardingStyles } from './onboardingStyles';
import { OnboardingConsentInForce } from './OnboardingConsentInForce';

interface OnboardingCollectionConsentProps {
  /** Advance to the next step once the answer is recorded. */
  onNext: () => void;
}

export const COLLECTION_SAVE_FAILED_MESSAGE = CONSENT_SAVE_FAILED_MESSAGE;
export const COLLECTION_ALLOW_HINT = 'Stores and analyses your journal in the cloud.';
export const COLLECTION_NOT_NOW_HINT = 'Stores nothing in the cloud. You can turn this on later in Settings.';

const copy = stepCopyFor('collection_consent');

/** This account's collection grant. Unreadable reads as none. */
async function collectionInForce(uid: string | null): Promise<boolean> {
  return loadTranscriptionPreference().then(
    (pref) => cloudConsentFor(pref, uid) !== null,
    () => false,
  );
}

/**
 * The first onboarding consent card (GOO-1102), right after Welcome: storing and analysing the
 * journal in the cloud. It shows the signed disclosure's title and summary, with the full text one
 * tap away (CloudDisclosureNotice, GOO-1003), then two equal answers with nothing preselected.
 *
 * - Allow records the grant: the cloud engine and its consent in one write
 *   (saveCloudChoiceWithConsent, channel app_onboarding). A failed write keeps the card with a
 *   Retry, because moving on would leave the person believing they had allowed it.
 * - Not now records nothing and moves on, once a fresh read finds no grant. A grant found then
 *   (one that landed after the card was shown) is held instead: Not now never looks like it took
 *   back a grant, and taking it back is a withdrawal, which lives in Settings.
 *
 * Back from a later step remounts the card; a grant already in force is held
 * (OnboardingConsentInForce), never recorded twice. The card shows no answer until it knows which
 * applies, and follows every consent write that lands (onTranscriptionPreferenceLanded).
 */
export function OnboardingCollectionConsent({ onNext }: OnboardingCollectionConsentProps) {
  const { colors, type } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  const disclosure = useCloudDisclosureSheet();
  // null until read: no answer is offered before the card knows whether one is already in force.
  const [inForce, setInForce] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // Read synchronously, so a second tap before the re-render cannot record twice.
  const savingRef = useRef(false);
  // Back unmounts the step mid-save; the result must not then advance from elsewhere.
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    // Each read is numbered, so a slow earlier one never overwrites a later answer.
    let latest = 0;
    const read = () => {
      const ticket = ++latest;
      void collectionInForce(useJournalStore.getState().uid).then((found) => {
        if (mounted.current && ticket === latest) setInForce(found);
      });
    };
    read();
    const off = onTranscriptionPreferenceLanded(read);
    return () => {
      mounted.current = false;
      off();
    };
  }, []);

  const allow = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveFailed(false);
    const saved = await saveCloudChoiceWithConsent(useJournalStore.getState().uid, Date.now(), 'app_onboarding');
    savingRef.current = false;
    if (!mounted.current) return;
    setSaving(false);
    if (saved) onNext();
    else setSaveFailed(true);
  };

  const notNow = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    const found = await collectionInForce(useJournalStore.getState().uid);
    savingRef.current = false;
    if (!mounted.current) return;
    if (found) setInForce(true);
    else onNext();
  };

  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      <CloudDisclosureNotice
        onOpenFull={disclosure.openFull}
        focusLinkSignal={disclosure.focusLinkSignal}
        style={styles.notice}
      />
      <Text style={[type.subheadline, base.subCopy]}>{copy.subCopy}</Text>
      {saveFailed ? (
        <InlineError message={COLLECTION_SAVE_FAILED_MESSAGE} onRetry={() => void allow()} style={styles.error} />
      ) : null}
      {inForce === null ? null : inForce ? (
        <OnboardingConsentInForce onContinue={onNext} />
      ) : (
        <ConsentChoiceButtons
          busy={saving}
          onAllow={() => void allow()}
          onNotNow={() => void notNow()}
          allowHint={COLLECTION_ALLOW_HINT}
          notNowHint={COLLECTION_NOT_NOW_HINT}
        />
      )}
      <CloudDisclosureFullSheet visible={disclosure.fullOpen} onClose={disclosure.closeFull} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  notice: { marginTop: Spacing.sm },
  error: { marginTop: Spacing.lg },
});
