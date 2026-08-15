import { useRef } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../../theme/ThemeContext';
import { Tracking } from '../../../design-tokens/typography';
import { GoodPartsIcon } from '../../GoodPartsIcon';

interface RecordHeroRecordingProps {
  durationLabel: string;
  partialTranscript?: string;
  /** When set, this entry answers a prompt — shown as a reminder while recording. */
  promptText?: string;
  onPress: () => void;
}

export function RecordHeroRecording({ durationLabel, partialTranscript, promptText, onPress }: RecordHeroRecordingProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const scrollRef = useRef<ScrollView>(null);
  const hasText = !!partialTranscript && partialTranscript.trim().length > 0;
  return (
    <View style={styles.recordContent}>
      {promptText ? (
        <Text style={styles.answeringLabel} numberOfLines={2}>
          {promptText}
        </Text>
      ) : null}
      <View style={styles.recordingStateRow}>
        <View style={styles.liveDot} />
        <Text style={styles.recordingLabel}>RECORDING</Text>
      </View>
      <Text style={styles.recordTimer}>{durationLabel}</Text>
      {hasText ? (
        <ScrollView
          ref={scrollRef}
          style={styles.transcriptBox}
          contentContainerStyle={styles.transcriptContent}
          onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.transcriptText}>{partialTranscript}</Text>
        </ScrollView>
      ) : (
        <Text style={styles.recordSub}>Let any part speak. You can stop whenever.</Text>
      )}
      <TouchableOpacity
        onPress={onPress}
        style={styles.recordOrbStop}
        activeOpacity={0.86}
        accessibilityLabel="Stop recording"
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
    marginBottom: 10,
    paddingHorizontal: 8,
  },
  recordingStateRow: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.error,
  },
  recordingLabel: {
    fontFamily: type.captionBold.fontFamily,
    fontSize: 11,
    fontWeight: '700',
    color: colors.error,
    letterSpacing: Tracking.wide,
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
    marginTop: 8,
  },
  transcriptBox: {
    alignSelf: 'stretch',
    maxHeight: 132,
    marginTop: 12,
    marginHorizontal: 4,
  },
  transcriptContent: {
    paddingVertical: 2,
  },
  transcriptText: {
    fontFamily: type.journalBody.fontFamily,
    fontSize: 15,
    lineHeight: 23,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  recordOrbStop: {
    width: 78,
    height: 78,
    borderRadius: 39,
    marginTop: 18,
    backgroundColor: colors.error,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.error,
    shadowOffset: { width: 0, height: 7 },
    shadowOpacity: 0.28,
    shadowRadius: 16,
  },
  });
