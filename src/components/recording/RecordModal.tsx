import { useEffect, useRef } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { hitSlopToReach, Radius, Shadow, Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { MicrophoneAccess } from '../permissions/MicrophoneAccess';
import { InlineError } from '../primitives/InlineError';
import { RecordHeroRecording } from '../journal/recordHero/RecordHeroRecording';
import { formatRecordingDuration, MIC_DENIED_ERROR } from '../../services/recordingFlowMessages';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { modalTopInset } from '../primitives/modalTopInset';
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
  opening?: boolean;
  onStop: () => void;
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
  opening = false,
  onStop,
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
    if (opening) {
      onStop();
      onClose();
      return;
    }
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
      <View
        style={[
          styles.root,
          { backgroundColor: colors.background, paddingTop: modalTopInset(insets.top, 'pageSheet') + Spacing.sm, paddingBottom: insets.bottom },
        ]}
      >
        <View style={styles.header}>
          <TouchableOpacity activeOpacity={ActiveOpacity}
            onPress={handleClose}
            hitSlop={CLOSE_SLOP}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <GoodPartsIcon name="close" size={CLOSE_GLYPH} color={colors.textSecondary} />
          </TouchableOpacity>
          <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]}>REFLECT</Text>
          <View style={styles.closeBalance} />
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          {presentation && (
            <View style={[styles.subjectCard, { backgroundColor: colors.surfaceCard, borderColor: colors.hairline }]}>
              {/* A subject-supplied accentColor (a role hue — semantic) still overrides.
                  The fallback is textSecondary, not accentText: primary is this view's one
                  accent (the record orb), so the eyebrow stays neutral. */}
              <Text
                style={[
                  type.sectionEyebrow,
                  styles.subjectEyebrow,
                  { color: presentation.accentColor || colors.textSecondary },
                ]}
              >
                {presentation.eyebrow}
              </Text>
              <Text style={[type.title2, { fontSize: 20 }]}>{presentation.heading}</Text>
              {/* Dropped rather than rendered empty: a part or mention detected in a single
                  entry often has no summary yet, and a blank line reads as a loading state. */}
              {presentation.body && (
                <Text style={[type.subheadline, styles.subjectBody, { color: colors.textSecondary }]} numberOfLines={4}>
                  {presentation.body}
                </Text>
              )}
            </View>
          )}
          {recording || opening ? (
            <RecordHeroRecording
              opening={opening}
              durationLabel={formatRecordingDuration(duration)}
              partialTranscript={partialTranscript}
              onPress={handleClose}
            />
          ) : (
            <View style={styles.idle}>
              <Text style={[styles.prompt, { color: colors.textSecondary }]}>Speak freely about this.</Text>
              <TouchableOpacity
                onPress={onRecord}
                style={[styles.orb, { backgroundColor: colors.primary }]}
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
          {/* A failed start is shown next to the orb that caused it, in the legible
              errorText role and announced as an alert; a hint stays quiet copy. */}
          {error === MIC_DENIED_ERROR ? (
            <MicrophoneAccess />
          ) : error ? (
            // iOS hears this through useFailedSaveAnnouncement and afterRecordTap, which wait
            // for the app to be back; the row speaking too would double it (goodparts-rmr).
            <InlineError message={error} style={styles.footer} announce={false} />
          ) : hint ? (
            <Text style={[styles.footer, styles.hint, { color: colors.textMuted }]}>{hint}</Text>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

// GOO-439: the visual is the bare 18pt '✕' glyph (~12pt of advance width) — NOT
// the earlier "38pt" number, which had the old 10pt hand-rolled slop priced in.
// Width is underestimated so the slop errs large.
const CLOSE_SLOP = hitSlopToReach(12, 18);
/** The close glyph's size; a same-width spacer balances the centered eyebrow. */
const CLOSE_GLYPH = 18;
const ORB_SIZE = 84;

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    root: { flex: 1 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: Spacing.screenHorizontal,
      paddingBottom: Spacing.sm,
    },
    closeBalance: { width: CLOSE_GLYPH },
    body: { padding: Spacing.xl },
    subjectCard: { padding: Spacing.lg, borderRadius: Radius.xl, borderWidth: 0.5, marginBottom: Spacing.xxl },
    subjectEyebrow: { marginBottom: Spacing.xs },
    subjectBody: { marginTop: Spacing.sm },
    idle: { alignItems: 'center', paddingVertical: Spacing.xxl, gap: Spacing.lg },
    prompt: { fontSize: 14, textAlign: 'center' },
    // Shadow.hero replaces the tinted primaryDeep glow: a neutral lift that reads in both themes.
    orb: {
      width: ORB_SIZE,
      height: ORB_SIZE,
      borderRadius: ORB_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      ...Shadow.hero,
    },
    footer: { marginTop: Spacing.xl },
    hint: { fontSize: 13, textAlign: 'center' },
  });
