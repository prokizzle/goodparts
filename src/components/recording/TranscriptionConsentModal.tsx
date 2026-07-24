import React from 'react';
import { Modal, View, Text, TouchableOpacity } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Typography } from '../../design-tokens/typography';
import { makeStyles } from './TranscriptionConsentModal.styles';

interface TranscriptionConsentModalProps {
  visible: boolean;
  /** User agreed to cloud transcription — stamp consent and proceed with the upload. */
  onAccept: () => void;
  /** User declined — transcribe this entry on-device instead. */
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
  const { colors } = useTheme();
  const styles = makeStyles(colors);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDecline}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <Text style={[Typography.title2, styles.title, { color: colors.textPrimary }]}>
            Transcribe in the cloud?
          </Text>
          <Text style={[Typography.body, styles.body, { color: colors.textSecondary }]}>
            Your recording is sent securely off-device, transcribed, then deleted. It's never used
            to train AI. You can switch to Private (on-device) mode anytime in Settings.
          </Text>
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
            accessibilityLabel="Keep transcription on device"
            style={styles.secondaryBtn}
            onPress={onDecline}
            activeOpacity={0.7}
          >
            <Text style={[styles.secondaryText, { color: colors.textSecondary }]}>
              Keep it on my device
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}
