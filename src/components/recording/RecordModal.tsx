import { useEffect, useRef } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { RecordHeroRecording } from '../journal/recordHero/RecordHeroRecording';
import { formatRecordingDuration } from '../../services/recordingFlowMessages';
import type { Insight } from '../../data/model';

interface RecordModalProps {
  /** The insight being reflected on; the modal is visible while non-null (GOO-317). */
  insight: Insight | null;
  recording: boolean;
  duration: number;
  partialTranscript: string;
  error: string | null;
  hint: string | null;
  /** Returns true when a fresh start was dispatched (see RecordingProvider). */
  beginRecord: (promptId: string | null) => boolean;
  onClose: () => void;
}

export function RecordModal({
  insight,
  recording,
  duration,
  partialTranscript,
  error,
  hint,
  beginRecord,
  onClose,
}: RecordModalProps) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const styles = makeStyles(colors);

  // Whether the modal dispatched the in-flight take (the recording flow is shared,
  // so ignore takes started elsewhere, e.g. the journal card). Set on dispatch so
  // it's known even during the start-pending window before `recording` flips true.
  const startedHereRef = useRef(false);
  const wasRecordingRef = useRef(false);
  // The user asked to close during the start-pending window — stop the take the
  // instant it actually begins (a dispatched native start can't be cancelled).
  const closeRequestedRef = useRef(false);

  useEffect(() => {
    if (!insight) {
      // Modal hidden — ignore recording changes from other surfaces (the journal).
      startedHereRef.current = false;
      wasRecordingRef.current = false;
      closeRequestedRef.current = false;
      return;
    }
    if (!wasRecordingRef.current && recording) {
      startedHereRef.current = true;
      // Close was requested mid-start: stop the take now that it's running.
      if (closeRequestedRef.current) beginRecord(null);
    }
    // A dispatched start that FAILED (error surfaced, `recording` never flipped
    // true) can't be stopped — if a close was requested during that window, honour
    // it now so the modal can't hang waiting for a take that never began.
    if (closeRequestedRef.current && !recording && error) {
      closeRequestedRef.current = false;
      startedHereRef.current = false;
      onClose();
    }
    // Auto-close when the modal's own take stops (enqueued + transcribing in the feed).
    if (startedHereRef.current && wasRecordingRef.current && !recording) {
      startedHereRef.current = false;
      onClose();
    }
    wasRecordingRef.current = recording;
  }, [insight, recording, error, beginRecord, onClose]);

  // Insight takes are free-form (an insight isn't a server prompt): promptId null.
  const onRecord = () => {
    if (beginRecord(null)) startedHereRef.current = true; // start dispatched
  };

  // Closing mid-take must stop the mic (the modal is the only stop control).
  const handleClose = () => {
    if (recording) {
      beginRecord(null); // stop; the auto-close effect dismisses when it settles
      return;
    }
    if (startedHereRef.current && !error) {
      // A start was dispatched but `recording` hasn't flipped true yet AND hasn't
      // failed — can't stop mid-start, so flag to stop + close the instant it begins.
      closeRequestedRef.current = true;
      return;
    }
    // Idle, or a dispatched start already failed (error, no take) — nothing to stop.
    onClose();
  };

  return (
    <Modal visible={!!insight} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleClose}>
      <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top + 8 }]}>
        <View style={styles.header}>
          <TouchableOpacity
            onPress={handleClose}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <GoodPartsIcon name="close" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
          <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>REFLECT</Text>
          <View style={{ width: 18 }} />
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          {insight && (
            <View style={[styles.insightCard, { backgroundColor: colors.surfaceCard, borderColor: colors.hairline }]}>
              <Text style={[Typography.sectionEyebrow, { color: insight.accentColor || colors.accent, marginBottom: 4 }]}>
                {insight.type.toUpperCase()}
              </Text>
              <Text style={[Typography.title2, { fontSize: 20 }]}>{insight.title}</Text>
              <Text style={[Typography.subheadline, { marginTop: 6, color: colors.textSecondary }]}>{insight.body}</Text>
            </View>
          )}
          {recording ? (
            <RecordHeroRecording
              durationLabel={formatRecordingDuration(duration)}
              partialTranscript={partialTranscript}
              onPress={onRecord}
            />
          ) : (
            <View style={styles.idle}>
              <Text style={[styles.prompt, { color: colors.textSecondary }]}>Speak freely about this.</Text>
              <TouchableOpacity
                onPress={onRecord}
                style={[styles.orb, { backgroundColor: colors.primary, shadowColor: colors.primaryDeep }]}
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel="Start recording"
              >
                <GoodPartsIcon name="micFill" size={28} color={colors.white} />
              </TouchableOpacity>
            </View>
          )}
          {(hint || error) && (
            <Text style={[styles.footer, { color: error ? colors.error : colors.textMuted }]}>{error || hint}</Text>
          )}
        </ScrollView>
      </View>
    </Modal>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    root: { flex: 1 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingBottom: 8,
    },
    body: { padding: 20, paddingBottom: 48 },
    insightCard: { padding: 18, borderRadius: 18, borderWidth: 0.5, marginBottom: 28 },
    idle: { alignItems: 'center', paddingVertical: 24, gap: 18 },
    prompt: { fontSize: 14, textAlign: 'center' },
    orb: {
      width: 84,
      height: 84,
      borderRadius: 42,
      alignItems: 'center',
      justifyContent: 'center',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.24,
      shadowRadius: 16,
    },
    footer: { fontSize: 13, textAlign: 'center', marginTop: 20 },
  });
