import { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import BottomSheet, { BottomSheetView } from '@gorhom/bottom-sheet';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { RecordHeroRecording } from '../journal/recordHero/RecordHeroRecording';
import { TAB_BAR_OCCUPIED_HEIGHT } from '../navigation/tabBarMetrics';
import {
  RECORDING_SHEET_COLLAPSED_HEIGHT,
  RECORDING_SHEET_EXPANDED_HEIGHT,
  RECORDING_SHEET_FOREGROUND_NOTE,
  RECORDING_SHEET_INITIAL_INDEX,
  isRecordingSheetExpanded,
  recordingSheetAccessibilityLabel,
} from './recordingSheetState';

interface RecordingSheetProps {
  /** Elapsed time, pre-formatted by the caller (formatRecordingDuration). */
  durationLabel: string;
  /** Live partial transcript, shown in the expanded view. '' while there is none. */
  partialTranscript: string;
  /**
   * Prompt this take answers, shown in the expanded view when supplied. Optional and
   * currently NOT passed: the selected prompt lives in the journal screen (cardPrompt),
   * not in RecordingProvider, so wiring it here would mean threading new state through
   * the provider. The prop exists so that stays a one-line change.
   */
  promptText?: string;
  /** Stop the take. Same fast-stop path the hero used: writes the WAV, enqueues, returns. */
  onStop: () => void;
}

/**
 * The global recording surface. Docked above the tab bar while a take is live, so
 * recording stays visible and stoppable from every tab.
 *
 * Mount only when shouldShowRecordingSheet() says so — this component does not gate
 * itself, and rendering it unconditionally would show a sheet with no live take.
 *
 * This exists because the recorder is module-level (services/recording.ts) and in-app
 * navigation does not change AppState: before this, tabbing away from the journal left
 * the mic running with no indicator and no stop control anywhere, while the duration cap
 * kept counting. The journal hero now collapses while recording and this owns the UI.
 *
 * Expanded content reuses RecordHeroRecording — the exact component the hero used to
 * render — so there is one visual language for "a take is running" rather than a second
 * implementation that drifts. RecordModal still renders its own copy for the insight
 * flow, which is why the caller gates this sheet on that modal being closed.
 */
export function RecordingSheet({
  durationLabel,
  partialTranscript,
  promptText,
  onStop,
}: RecordingSheetProps) {
  const { colors } = useTheme();
  const sheetRef = useRef<BottomSheet>(null);
  // Seeded through the same predicate onChange uses, rather than a comparison written out
  // here. It gates the expanded content's mount AND the status row's screen-reader label,
  // so any disagreement between the seed and the handler shows up as an expanded sheet
  // with nothing in it, announcing a swipe hint for a gesture already performed.
  const [expanded, setExpanded] = useState(isRecordingSheetExpanded(RECORDING_SHEET_INITIAL_INDEX));
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // Content-only. The sheet is lifted clear of the tab bar by detached + bottomInset
  // below, NOT by growing into the bar's space: anything that makes the sheet span the
  // bar also makes its touch area cover the bar, so the tabs stop working while a take
  // runs — which would defeat the whole point of recording staying browsable.
  const snapPoints = useMemo(
    () => [RECORDING_SHEET_COLLAPSED_HEIGHT, RECORDING_SHEET_EXPANDED_HEIGHT],
    [],
  );

  const handleStop = useCallback(() => {
    onStop();
  }, [onStop]);

  return (
    <BottomSheet
      ref={sheetRef}
      index={RECORDING_SHEET_INITIAL_INDEX}
      snapPoints={snapPoints}
      // detached + bottomInset is the library's mechanism for a sheet that floats above
      // something — here the tab bar, at its real per-platform height. detached is what
      // makes bottomInset lift the sheet rather than only scale percentage detents.
      detached
      bottomInset={TAB_BAR_OCCUPIED_HEIGHT}
      style={styles.detachedSheet}
      onChange={(index) => setExpanded(isRecordingSheetExpanded(index))}
      // A live take must never be swipe-dismissible: losing the sheet would strand the
      // recording with no stop control, which is the exact bug this component fixes.
      enablePanDownToClose={false}
      backgroundStyle={styles.sheetBackground}
      handleIndicatorStyle={styles.handle}
    >
      <BottomSheetView style={styles.content}>
        {/* Collapsed row. Stays rendered when expanded so the stop control never moves
            out from under a thumb that is already reaching for it. */}
        {/* NOT an `accessible` container. Grouping these into one element would make the
            bar a single focus target and take the Stop button out of the accessibility
            tree — stranding screen-reader users in the collapsed state with no reachable
            way to end the take, which is the one control this sheet exists to guarantee.
            Instead the decorative dot and label are hidden and the timer carries the full
            announcement, so the bar reads as exactly two stops: status, then Stop. */}
        <View style={styles.bar}>
          <View
            style={styles.liveDot}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          />
          <Text
            style={styles.barLabel}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            RECORDING
          </Text>
          <Text
            style={styles.barTimer}
            accessibilityLabel={recordingSheetAccessibilityLabel(durationLabel, expanded)}
          >
            {durationLabel}
          </Text>
          <TouchableOpacity
            onPress={handleStop}
            style={styles.stopButton}
            activeOpacity={0.86}
            accessibilityLabel="Stop recording"
            accessibilityRole="button"
          >
            <GoodPartsIcon name="stop" size={18} color={colors.white} />
          </TouchableOpacity>
        </View>

        {/* Mounted only while expanded. Rendering it collapsed put a SECOND Stop button
            in the accessibility tree off-screen — the same class of bug as the
            `accessible` container above — and kept RecordHeroRecording's ScrollView
            auto-scrolling on every partial-transcript update for a view nobody could
            see. */}
        {expanded ? (
          <View style={styles.expanded}>
            <RecordHeroRecording
              durationLabel={durationLabel}
              partialTranscript={partialTranscript}
              promptText={promptText}
              onPress={handleStop}
            />
            <Text style={styles.foregroundNote}>{RECORDING_SHEET_FOREGROUND_NOTE}</Text>
          </View>
        ) : null}
      </BottomSheetView>
    </BottomSheet>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    sheetBackground: {
      backgroundColor: colors.surface,
    },
    handle: {
      backgroundColor: colors.textMuted,
      width: 36,
    },
    // Detached sheets float, so they carry their own horizontal inset.
    detachedSheet: {
      marginHorizontal: 12,
    },
    content: {
      flex: 1,
      paddingHorizontal: 20,
    },
    bar: {
      height: 56,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
    },
    liveDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.error,
    },
    barLabel: {
      fontFamily: Typography.captionBold.fontFamily,
      fontSize: 11,
      fontWeight: '700',
      color: colors.error,
      letterSpacing: 1.2,
    },
    barTimer: {
      flex: 1,
      fontFamily: Typography.display.fontFamily,
      fontSize: 20,
      color: colors.textPrimary,
      fontVariant: ['tabular-nums'],
    },
    stopButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.error,
      alignItems: 'center',
      justifyContent: 'center',
    },
    expanded: {
      paddingTop: 8,
    },
    foregroundNote: {
      marginTop: 14,
      fontSize: 12.5,
      lineHeight: 18,
      color: colors.textSecondary,
      textAlign: 'center',
    },
  });
