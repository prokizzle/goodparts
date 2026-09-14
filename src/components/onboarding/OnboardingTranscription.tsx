import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { STEP_COPY } from './onboardingCopy';
import { makeOnboardingStyles } from './onboardingStyles';
import {
  saveTranscriptionChoice,
  saveCloudChoiceWithConsent,
} from '../../services/transcriptionPreference';
import { prefetchWhisperModel } from '../../services/recording';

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
  { label: 'Private · on-device', desc: 'Never leaves your device and works offline. Downloads a ~148 MB model first.' },
];

const copy = STEP_COPY[3];

/**
 * The transcription engine-select step. This is the PRIMARY consent surface for
 * cloud transcription (see the Phase-3 plan amendment): choosing Cloud both records
 * the choice AND stamps `cloudConsentGrantedAt`, so the first off-device upload
 * carries informed consent without a separate recording-time modal. Choosing Private
 * pre-warms the on-device Whisper model. Persistence is best-effort and never blocks
 * advancing (the non-blocking-onboarding principle).
 */
export function OnboardingTranscription({ onNext }: OnboardingTranscriptionProps) {
  const { colors, type } = useTheme();
  const base = makeOnboardingStyles(colors, type);
  const [selected, setSelected] = useState(0);

  const handleContinue = () => {
    if (selected === 0) {
      // Cloud: record the choice and capture consent in one write, so storage can never
      // hold the choice without the consent.
      void saveCloudChoiceWithConsent(Date.now());
    } else {
      // Private: record the choice and start the on-device model download now so it
      // is ready by the time the user records.
      void saveTranscriptionChoice('onDevice');
      prefetchWhisperModel().catch(() => {});
    }
    onNext();
  };

  return (
    <ScrollView contentContainerStyle={base.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text style={[type.display, base.headline, { fontSize: 26 }]}>{copy.headline}</Text>
      <Text style={[type.subheadline, base.subCopy]}>{copy.subCopy}</Text>

      <View style={base.list}>
        {OPTIONS.map((opt, i) => (
          <TouchableOpacity
            key={i}
            style={[base.card, selected === i && base.cardSelected]}
            onPress={() => setSelected(i)}
            activeOpacity={0.7}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected === i }}
          >
            <View style={[base.radio, selected === i && base.radioSelected]}>
              {selected === i && <GoodPartsIcon name="check" size={12} color={colors.textOnPrimary} />}
            </View>
            <View style={styles.text}>
              <Text style={type.title3}>{opt.label}</Text>
              <Text style={[type.footnote, styles.desc, { color: colors.textSecondary }]}>{opt.desc}</Text>
            </View>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={[type.footnote, styles.disclosure, { color: colors.textSecondary }]}>
        With Cloud, your recording is sent securely off-device, transcribed, then deleted.
        It's never used to train AI. Switch to Private any time in Settings.
      </Text>

      <TouchableOpacity style={base.cta} onPress={handleContinue} activeOpacity={0.85} accessibilityRole="button">
        <Text style={base.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  text: { flex: 1 },
  desc: { marginTop: Spacing.xs },
  // GOO-443: type.footnote owns the scaled line box.
  disclosure: { marginTop: Spacing.xl },
});
