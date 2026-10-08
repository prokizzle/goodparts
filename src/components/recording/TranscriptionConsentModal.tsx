import React, { useEffect, useState } from 'react';
import { Modal, ScrollView, View, Text, TouchableOpacity } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { makeStyles } from './TranscriptionConsentModal.styles';
import { ON_DEVICE_TRANSCRIPTION_SELECTABLE } from '../../services/transcription/transcriberConfig';
import { CloudDisclosureNotice } from '../consent/CloudDisclosureNotice';
import { CloudDisclosureFull } from '../consent/CloudDisclosureFull';

// Declining has to offer something true. While on-device is selectable it is a second engine
// ("keep it on my device"); while it is not (v1, GOO-574) it is only "not this take", and
// promising a Settings switch that no longer exists would be worse than the friction it saves.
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
 *
 * The disclosure is layered (GOO-1003): the summary with its grant buttons, and the full text
 * swapped into the same card. Not a second Modal: iOS will not present one over this one.
 */
export function TranscriptionConsentModal({
  visible,
  onAccept,
  onDecline,
}: TranscriptionConsentModalProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const [view, setView] = useState<'summary' | 'full'>('summary');
  // Counts returns from the full text to the summary: each one moves focus back to the link.
  const [focusLinkSignal, setFocusLinkSignal] = useState(0);
  const showSummary = () => {
    setView('summary');
    setFocusLinkSignal((n) => n + 1);
  };

  // The next time it is shown, it opens on the summary and its buttons again.
  useEffect(() => {
    if (!visible) {
      setView('summary');
      setFocusLinkSignal(0);
    }
  }, [visible]);

  return (
    <Modal
      testID="transcription-consent-modal"
      visible={visible}
      transparent
      animationType="fade"
      // On the full text, the platform back action is Back; only on the summary is it a decline.
      onRequestClose={view === 'full' ? showSummary : onDecline}
    >
      <View style={styles.backdrop}>
        {/* Keyed by view so each swap starts at the top, with its heading and Back in sight. */}
        <ScrollView
          key={view}
          testID="transcription-consent-scroll"
          style={styles.card}
          contentContainerStyle={styles.cardContent}
        >
          {view === 'full' ? (
            <CloudDisclosureFull closeLabel="Back" onClose={showSummary} />
          ) : (
            <>
              <CloudDisclosureNotice
                onOpenFull={() => setView('full')}
                focusLinkSignal={focusLinkSignal}
                style={styles.notice}
              />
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
            </>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}
