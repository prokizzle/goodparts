import { RECORDING_OPENING_MESSAGE } from '../../recording/recordingSheetState';
import { useRef } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View, type ScrollViewInstance } from 'react-native';
import { useTheme } from '../../../theme/ThemeContext';
import { Spacing } from '../../../design-tokens/spacing';
import { ActiveOpacity } from '../../../design-tokens/interaction';
import { useReduceMotionLive } from '../../../hooks/useReduceMotionLive';
import { GoodPartsIcon } from '../../GoodPartsIcon';

interface RecordHeroRecordingProps {
  durationLabel: string;
  opening?: boolean;
  partialTranscript?: string;
  /** When set, this entry answers a prompt — shown as a reminder while recording. */
  promptText?: string;
  onPress: () => void;
}

export function RecordHeroRecording({ durationLabel, opening = false, partialTranscript, promptText, onPress }: RecordHeroRecordingProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const scrollRef = useRef<ScrollViewInstance>(null);
  // Live Reduce Motion: the transcript follows its tail with a jump instead of a
  // smooth scroll when the user has asked for less motion.
  const reduceMotion = useReduceMotionLive();
  const hasText = !!partialTranscript && partialTranscript.trim().length > 0;
  return (
    <View style={styles.recordContent}>
      {promptText ? (
        <Text style={styles.answeringLabel} numberOfLines={2}>
          {promptText}
        </Text>
      ) : null}
      <View style={styles.recordingStateRow}>
        <View style={[styles.liveDot, opening && { backgroundColor: colors.textMuted }]} />
        <Text style={[type.microWide, styles.recordingLabel]}>{opening ? 'OPENING MIC' : 'RECORDING'}</Text>
      </View>
      <Text style={styles.recordTimer}>{opening ? '…' : durationLabel}</Text>
      {hasText ? (
        <ScrollView
          ref={scrollRef}
          style={styles.transcriptBox}
          contentContainerStyle={styles.transcriptContent}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: reduceMotion !== true })}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.transcriptText}>{partialTranscript}</Text>
        </ScrollView>
      ) : (
        <Text style={styles.recordSub}>{opening ? RECORDING_OPENING_MESSAGE : 'Let any part speak. You can stop whenever.'}</Text>
      )}
      <TouchableOpacity
        onPress={onPress}
        style={styles.recordOrbStop}
        activeOpacity={ActiveOpacity}
        accessibilityLabel={opening ? 'Cancel recording' : 'Stop recording'}
        accessibilityRole="button"
      >
        {/* GOO-437: on-fill glyph duty — textOnPrimary flips to dark ink in dark
            mode, where the error fill is light (raw white sat at 3.03:1). */}
        <GoodPartsIcon name="stop" size={26} color={colors.textOnPrimary} />
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
  recordContent: {
    alignItems: 'center',
  },
  answeringLabel: {
    fontFamily: type.subheadline.fontFamily,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: Spacing.md,
    paddingHorizontal: Spacing.sm,
  },
  recordingStateRow: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.error,
  },
  // Copy on the canvas takes errorText; `error` stays the fill (dot, stop orb).
  recordingLabel: {
    color: colors.errorText,
  },
  recordTimer: {
    fontFamily: type.display.fontFamily,
    fontSize: 38,
    lineHeight: 44,
    color: colors.textPrimary,
    fontVariant: ['tabular-nums'],
  },
  recordSub: {
    fontSize: 13.5,
    lineHeight: 19,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: Spacing.sm,
  },
  transcriptBox: {
    alignSelf: 'stretch',
    maxHeight: 132,
    marginTop: Spacing.md,
    marginHorizontal: Spacing.xs,
  },
  transcriptContent: {
    paddingVertical: Spacing.xs,
  },
  transcriptText: {
    fontFamily: type.journalBody.fontFamily,
    fontSize: 15,
    lineHeight: 23,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  // No coloured glow under the stop orb: the solid error fill carries it.
  recordOrbStop: {
    width: 78,
    height: 78,
    borderRadius: 39,
    marginTop: Spacing.xl,
    backgroundColor: colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  });
