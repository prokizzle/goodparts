import React from 'react';
import { Modal, View, Text, TouchableOpacity } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { makeStyles } from './TranscriptionConsentModal.styles';
import { ON_DEVICE_TRANSCRIPTION_SELECTABLE } from '../../services/transcription/transcriberConfig';

// Declining has to offer something true. While on-device is selectable it is a second engine
// ("keep it on my device"); while it is not (v1, GOO-574) it is only "not this take", and
// promising a Settings switch that no longer exists would be worse than the friction it saves.
const BODY = ON_DEVICE_TRANSCRIPTION_SELECTABLE
  ? "Your recording is sent securely off-device, transcribed, then deleted. It's never used to train AI. You can switch to Private (on-device) mode anytime in Settings."
  : "Your recording is sent securely off-device, transcribed, then deleted. It's never used to train AI.";
const DECLINE_LABEL = ON_DEVICE_TRANSCRIPTION_SELECTABLE ? 'Keep it on my device' : 'Not now';
const DECLINE_A11Y_LABEL = ON_DEVICE_TRANSCRIPTION_SELECTABLE
  ? 'Keep transcription on device'
  : 'Do not transcribe this recording';

interface TranscriptionConsentModalProps {
  visible: boolean;
  /** User agreed to cloud transcription — stamp consent and proceed with the upload. */
  onAccept: () => void;
  /**
   * User declined. What that means depends on whether on-device is selectable: with it on,
   * the take is transcribed on-device instead; with it off (v1, GOO-574) there is no second
   * engine to fall back to, so the take is simply dropped and nothing is recorded.
   */
  onDecline: () => void;
}

/**
 * Just-in-time consent for cloud transcription. Presentational only: the caller
 * owns persistence + the recording decision (see RecordingProvider). This is a
 * residual safety net — onboarding and Settings are the primary consent surfaces —
 * so it appears only when a cloud upload is about to happen with no recorded consent.
 */
export function TranscriptionConsentModal({
  visible,
  onAccept,
  onDecline,
}: TranscriptionConsentModalProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDecline}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={[type.title2, styles.title, { color: colors.textPrimary }]}>
            Transcribe in the cloud?
          </Text>
          <Text style={[type.body, styles.body, { color: colors.textSecondary }]}>{BODY}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Use cloud transcription"
            style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
            onPress={onAccept}
            activeOpacity={0.85}
          >
            <Text style={[styles.primaryText, { color: colors.textOnPrimary }]}>
              Continue with cloud
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={DECLINE_A11Y_LABEL}
            style={styles.secondaryBtn}
            onPress={onDecline}
            activeOpacity={0.7}
          >
            <Text style={[styles.secondaryText, { color: colors.textSecondary }]}>
              {DECLINE_LABEL}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
