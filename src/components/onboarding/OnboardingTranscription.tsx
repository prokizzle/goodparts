import React, { useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { STEP_COPY } from './onboardingCopy';
import {
  saveTranscriptionChoice,
  saveCloudConsent,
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
  const styles = makeStyles(colors, type);
  const [selected, setSelected] = useState(0);

  const handleContinue = () => {
    if (selected === 0) {
      // Cloud: record the choice and capture consent in the same step.
      void saveTranscriptionChoice('cloud');
      void saveCloudConsent(Date.now());
    } else {
      // Private: record the choice and start the on-device model download now so it
      // is ready by the time the user records.
      void saveTranscriptionChoice('onDevice');
      prefetchWhisperModel().catch(() => {});
    }
    onNext();
  };

  return (
    <ScrollView contentContainerStyle={styles.screen}>
      <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>{copy.eyebrow}</Text>
      <Text style={[type.display, { fontSize: 26, marginTop: 10 }]}>{copy.headline}</Text>
      <Text style={[type.subheadline, { marginTop: 10, color: colors.textSecondary }]}>
        {copy.subCopy}
      </Text>

      <View style={{ marginTop: 24, gap: 10 }}>
        {OPTIONS.map((opt, i) => (
          <TouchableOpacity
            key={i}
            style={[styles.card, selected === i && styles.cardSelected]}
            onPress={() => setSelected(i)}
            activeOpacity={0.7}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected === i }}
          >
            <View style={[styles.radio, selected === i && styles.radioSelected]}>
              {selected === i && <GoodPartsIcon name="check" size={12} color="#fff" />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={type.title3}>{opt.label}</Text>
              <Text style={[type.footnote, { marginTop: 4, color: colors.textSecondary }]}>
                {opt.desc}
              </Text>
            </View>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={[type.footnote, styles.disclosure, { color: colors.textSecondary }]}>
        With Cloud, your recording is sent securely off-device, transcribed, then deleted.
        It's never used to train AI. Switch to Private any time in Settings.
      </Text>

      <TouchableOpacity style={styles.cta} onPress={handleContinue} activeOpacity={0.85} accessibilityRole="button">
        <Text style={styles.ctaText}>{copy.ctaLabel}</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) => StyleSheet.create({
  screen: { padding: 32, paddingBottom: 160 },
  // GOO-443: type.footnote owns the scaled line box.
  disclosure: { marginTop: 20 },
  cta: { marginTop: 24, height: 54, borderRadius: Radius.xl, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 16px rgba(63,80,56,0.25)' },
  ctaText: { fontFamily: type.headline.fontFamily, fontSize: 15, fontWeight: '700', color: colors.textOnPrimary },
  card: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: Radius.lg, backgroundColor: colors.surfaceCard, borderWidth: 1, borderColor: colors.hairline },
  cardSelected: { borderColor: colors.primary, backgroundColor: colors.primary + '08' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: 'rgba(46,59,42,0.18)', alignItems: 'center', justifyContent: 'center' },
  radioSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
});
