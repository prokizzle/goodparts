import { useEffect, useRef } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { hitSlopToReach } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { RecordHeroRecording } from '../journal/recordHero/RecordHeroRecording';
import { formatRecordingDuration } from '../../services/recordingFlowMessages';
import { ActiveOpacity } from '../../design-tokens/interaction';
import {
  reflectSubjectPresentation,
  reflectSubjectRef,
  type ReflectSubject,
  type ReflectSubjectRef,
} from '../../data/reflectSubject';

interface RecordModalProps {
  /**
   * What is being reflected on; the modal is visible while non-null (GOO-317).
   *
   * Widened from `Insight` to the four-variant `ReflectSubject` in GOO-375 — parts,
   * mentions and entries are reflect-able too, and all the modal ever needed from an
   * insight was an eyebrow, a heading and a line of body.
   */
  subject: ReflectSubject | null;
  recording: boolean;
  duration: number;
  partialTranscript: string;
  error: string | null;
  hint: string | null;
  /** Returns true when a fresh start was dispatched (see RecordingProvider). */
  beginRecord: (promptId: string | null, opts?: { subject?: ReflectSubjectRef | null }) => boolean;
  onClose: () => void;
}

export function RecordModal({
  subject,
  recording,
  duration,
  partialTranscript,
  error,
  hint,
  beginRecord,
  onClose,
}: RecordModalProps) {
  const { colors, type } = useTheme();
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
    if (!subject) {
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
  }, [subject, recording, error, beginRecord, onClose]);

  // Reflect takes answer no server prompt, whatever the subject — promptId stays null.
  // What the take was ABOUT rides `entries.subject_kind`/`subject_id` instead, carried
  // on the transcription job so it survives the modal closing and, if the queue does not
  // drain before the app does, the session ending (GOO-375).
  const onRecord = () => {
    if (beginRecord(null, { subject: reflectSubjectRef(subject) })) {
      startedHereRef.current = true; // start dispatched
    }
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

  const presentation = subject ? reflectSubjectPresentation(subject) : null;

  return (
    <Modal visible={!!subject} animationType="slide" presentationStyle="pageSheet" onRequestClose={handleClose}>
      <View style={[styles.root, { backgroundColor: colors.background, paddingTop: insets.top + 8 }]}>
        <View style={styles.header}>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={handleClose}
            hitSlop={CLOSE_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <GoodPartsIcon name="close" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
          <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>REFLECT</Text>
          <View style={{ width: 18 }} />
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          {presentation && (
            <View style={[styles.subjectCard, { backgroundColor: colors.surfaceCard, borderColor: colors.hairline }]}>
              {/* GOO-438: eyebrow is informational text — accentText fallback
                  (a subject-supplied accentColor still overrides). */}
              <Text
                style={[
                  type.sectionEyebrow,
                  { color: presentation.accentColor || colors.accentText, marginBottom: 4 },
                ]}
              >
                {presentation.eyebrow}
              </Text>
              <Text style={[type.title2, { fontSize: 20 }]}>{presentation.heading}</Text>
              {/* Dropped rather than rendered empty: a part or mention detected in a single
                  entry often has no summary yet, and a blank line reads as a loading state. */}
              {presentation.body && (
                <Text style={[type.subheadline, { marginTop: 6, color: colors.textSecondary }]}>
                  {presentation.body}
                </Text>
              )}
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
                {/* GOO-437: on-primary-fill glyph — textOnPrimary flips per palette
                    (white on the dark palette's sage primary was 2.15:1). */}
                <GoodPartsIcon name="micFill" size={28} color={colors.textOnPrimary} />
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

// GOO-439: the visual is the bare 18pt '✕' glyph (~12pt of advance width) — NOT
// the earlier "38pt" number, which had the old 10pt hand-rolled slop priced in.
// Width is underestimated so the slop errs large.
const CLOSE_SLOP = hitSlopToReach(12, 18);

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
    subjectCard: { padding: 18, borderRadius: 18, borderWidth: 0.5, marginBottom: 28 },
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
