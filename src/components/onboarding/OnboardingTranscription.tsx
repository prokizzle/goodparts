import React, { useEffect, useRef, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { InlineError } from '../primitives/InlineError';
import { CloudDisclosureNotice } from '../consent/CloudDisclosureNotice';
import { CloudDisclosureFullSheet } from '../consent/CloudDisclosureFull';
import { useCloudDisclosureSheet } from '../consent/useCloudDisclosureSheet';
import { STEP_COPY } from './onboardingCopy';
import { makeOnboardingStyles } from './onboardingStyles';
import {
  saveTranscriptionChoice,
  saveCloudChoiceWithConsent,
} from '../../services/transcriptionPreference';
import { prefetchWhisperModel } from '../../services/recording';
import { useJournalStore } from '../../store/journalStore';
import { ON_DEVICE_TRANSCRIPTION_SELECTABLE } from '../../services/transcription/transcriberConfig';

interface OnboardingTranscriptionProps {
  /** Advance to the next onboarding step once a choice is persisted. */
  onNext: () => void;
}

interface EngineOption {
  label: string;
  desc: string;
}

// Cloud is index 0 (the recommended default); Private is index 1. Order matters:
// the CTA handler maps the selected index to the persisted choice below.
const OPTIONS: readonly EngineOption[] = [
  { label: 'Cloud · recommended', desc: 'Instant, with nothing to download.' },
  { label: 'Private · on-device', desc: 'Never leaves your device and works offline. Downloads a 148 MB model first, starting on Wi-Fi.' },
];

const PRIVATE_INDEX = 1;
const SAVE_FAILED_MESSAGE = 'Couldn’t save your transcription choice. Please try again.';

// v1 (GOO-574): on-device is not selectable, so this step has nothing to choose between. It
// stays in the flow because it is the PRIMARY consent surface — dropping it would push every
// user onto the just-in-time modal instead. It renders as disclosure: what happens to a
// recording, and a Continue that stamps consent. See ON_DEVICE_TRANSCRIPTION_SELECTABLE.
const CHOOSABLE = ON_DEVICE_TRANSCRIPTION_SELECTABLE;
// "recommended" only means something next to an alternative; alone it reads as a hedge.
const VISIBLE_OPTIONS: readonly EngineOption[] = CHOOSABLE
  ? OPTIONS
  : [{ label: 'Cloud', desc: 'Instant, with nothing to download.' }];

const copy = STEP_COPY[3];
const SUB_COPY = CHOOSABLE
  ? copy.subCopy
  : 'Here is what happens to a recording after you stop talking.';

/**
 * The transcription engine-select step. This is the PRIMARY consent surface for
 * cloud transcription (see the Phase-3 plan amendment): choosing Cloud both records
 * the choice AND stamps `cloudConsentGrantedAt`, so the first off-device upload
 * carries informed consent without a separate recording-time modal. Choosing Private
 * pre-warms the on-device Whisper model.
 *
 * Continue waits for the choice to be written. A failed write leaves the service's cache
 * on what storage held before, which can be Cloud with consent from an earlier pass
 * through this step, so advancing past it would record with an engine the user did not
 * pick. The step stays with an inline Retry instead. Skip in the step shell still leaves
 * onboarding, so this is never a dead end.
 */
export function OnboardingTranscription({ onNext }: OnboardingTranscriptionProps) {
  const { colors, type } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  const [selected, setSelected] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const disclosure = useCloudDisclosureSheet();
  // Read synchronously, so a second tap before the re-render cannot start a second write.
  const savingRef = useRef(false);
  // Back or Skip unmounts this step while its write is in flight; the result must not then
  // advance the flow from wherever the user went.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const handleContinue = async () => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setSaveFailed(false);
    const onDevice = selected === PRIVATE_INDEX;
    // Cloud: the choice and its consent in one write, so storage can never hold the choice
    // without the consent. Private: the choice. Both resolve false on a failed write.
    const saved = onDevice
      ? await saveTranscriptionChoice('onDevice')
      : await saveCloudChoiceWithConsent(useJournalStore.getState().uid, Date.now(), 'app_onboarding');
    savingRef.current = false;
    // The on-device model download starts once Private is stored, as in Settings, so it is
    // ready by the time the user records. The choice is stored even if the step has gone.
    if (saved && onDevice) prefetchWhisperModel().catch(() => {});
    if (!mounted.current) return;
    setSaving(false);
    if (saved) onNext();
    else setSaveFailed(true);
  };

  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text style={[type.display, base.headline, { fontSize: 26 }]}>{copy.headline}</Text>
      <Text style={[type.subheadline, base.subCopy]}>{SUB_COPY}</Text>

      <View style={base.list}>
        {VISIBLE_OPTIONS.map((opt, i) =>
          // With one option there is nothing to choose, so it is not a radio: announcing an
          // unchangeable control as a selected radio tells a VoiceOver user a choice exists.
          CHOOSABLE ? (
            <TouchableOpacity
              key={i}
              style={[base.card, selected === i && base.cardSelected]}
              onPress={() => setSelected(i)}
              disabled={saving}
              activeOpacity={0.7}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected === i, disabled: saving }}
            >
              <View style={[base.radio, selected === i && base.radioSelected]}>
                {selected === i && <GoodPartsIcon name="check" size={12} color={colors.textOnPrimary} />}
              </View>
              <View style={styles.text}>
                <Text style={type.title3}>{opt.label}</Text>
                <Text style={[type.footnote, styles.desc, { color: colors.textSecondary }]}>{opt.desc}</Text>
              </View>
            </TouchableOpacity>
          ) : (
            <View key={i} style={base.card}>
              <View style={styles.text}>
                <Text style={type.title3}>{opt.label}</Text>
                <Text style={[type.footnote, styles.desc, { color: colors.textSecondary }]}>{opt.desc}</Text>
              </View>
            </View>
          ),
        )}
      </View>

      <CloudDisclosureNotice
        onOpenFull={disclosure.openFull}
        focusLinkSignal={disclosure.focusLinkSignal}
        style={styles.disclosure}
      />
      <CloudDisclosureFullSheet visible={disclosure.fullOpen} onClose={disclosure.closeFull} />

      {saveFailed ? (
        <InlineError message={SAVE_FAILED_MESSAGE} onRetry={() => void handleContinue()} style={styles.error} />
      ) : null}

      <TouchableOpacity
        style={base.cta}
        onPress={() => void handleContinue()}
        disabled={saving}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityState={{ disabled: saving, busy: saving }}
      >
        <Text style={base.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  text: { flex: 1 },
  desc: { marginTop: Spacing.xs },
  disclosure: { marginTop: Spacing.xl },
  error: { marginTop: Spacing.lg },
});
