import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Easing } from 'react-native-reanimated';
import { Motion } from '../../design-tokens/motion';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { RecordingWaveform } from './RecordingWaveform';
import type { RecordingLevel } from '../../services/recordingLevel';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { tabBarOccupiedHeight } from '../navigation/tabBarMetrics';
import {
  RECORDING_SHEET_FOREGROUND_NOTE,
  RECORDING_OPENING_MESSAGE,
  RECORDING_SHEET_PROMPT_LABEL,
  RECORDING_SHEET_INITIAL_INDEX,
  RECORDING_SHEET_COLLAPSED_INDEX,
  RECORDING_SHEET_EXPANDED_INDEX,
  isRecordingSheetExpanded,
  recordingSheetAccessibilityLabel,
  recordingSheetLayoutProps,
  recordingSheetTimerActions,
} from './recordingSheetState';

interface RecordingSheetProps {
  opening?: boolean;
  /** Hide the waveform and expanded copy for eyes-closed entry points. */
  minimal?: boolean;
  audioLevel: RefObject<RecordingLevel | null>;
  /** Elapsed time, pre-formatted by the caller (formatRecordingDuration). */
  durationLabel: string;
  /**
   * Prompt this take answers, echoed in the expanded view. Undefined for a free take
   * ("just speak freely"), which answers no prompt and so shows nothing.
   *
   * Supplied by the caller rather than looked up from the store by id, because the
   * journal card also offers local fallback prompts that have no server id — an id-based
   * lookup would silently show nothing for exactly those.
   */
  promptText?: string;
  /** Stop the take. Same fast-stop path the hero used: writes the WAV, enqueues, returns. */
  onStop: () => void;
  /**
   * The take has ended: slide the sheet down and out on a timing curve (goodparts-jss, MOT-02),
   * while the new take enters at the top. The provider only sets this when motion is allowed.
   */
  closing?: boolean;
  /** The sheet has finished sliding away; the provider unmounts it. */
  onClosed?: () => void;
}

/** The sheet's slide out on Stop: the standard transition, a timing curve, never a spring. */
export const RECORDING_SHEET_CLOSE_ANIMATION = { duration: Motion.gentle, easing: Easing.out(Easing.cubic) };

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
 * kept counting. This owns the live-take UI: the record controls on home and on the prompt
 * screen are disabled while a take is in flight and never stop one.
 *
 * Expanded adds mic amplitude, the prompt this take answers, and the foreground-only warning. It used to embed RecordHeroRecording, which brought a
 * second timer, a second stop control, and a transcript box that never fills — see the
 * comment at the expanded block. RecordModal still renders its own recording UI for the
 * insight flow, which is why the caller gates this sheet on that modal being closed.
 */
export function RecordingSheet({
  audioLevel,
  durationLabel,
  opening = false,
  minimal = false,
  promptText,
  onStop,
  closing = false,
  onClosed,
}: RecordingSheetProps) {
  const { colors, type } = useTheme();
  const sheetRef = useRef<BottomSheet>(null);
  // Seeded through the same predicate onChange uses, rather than a comparison written out
  // here. It gates the expanded content's mount AND the status row's screen-reader label,
  // so any disagreement between the seed and the handler shows up as an expanded sheet
  // with nothing in it, offering details already on screen.
  const [expanded, setExpanded] = useState(isRecordingSheetExpanded(RECORDING_SHEET_INITIAL_INDEX));
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // Every load-bearing layout prop comes from one covered helper rather than being written
  // out here. Each was previously a literal guarded only by a comment explaining why it
  // must not change, which meant removing any of them kept the whole suite green — the
  // failure that put enableDynamicSizing back to its library default of true. The reasons
  // now live next to assertions; see recordingSheetLayoutProps.
  //
  // The occupied height is a function of the bottom safe-area inset, not a constant: on
  // Android the tab bar grows by the system navigation bar under edge-to-edge (GOO-481),
  // and a sheet docked at the bare bar height would sit on top of the tab buttons.
  const insets = useSafeAreaInsets();
  const occupiedHeight = tabBarOccupiedHeight(insets.bottom);
  const layoutProps = useMemo(
    () => recordingSheetLayoutProps(occupiedHeight),
    [occupiedHeight],
  );

  useEffect(() => {
    if (minimal) setExpanded(false);
  }, [minimal]);

  // A sheet on its way out has no take left to stop.
  const handleStop = useCallback(() => {
    if (!closing) onStop();
  }, [closing, onStop]);

  useEffect(() => {
    if (closing) sheetRef.current?.close(RECORDING_SHEET_CLOSE_ANIMATION);
  }, [closing]);

  return (
    <BottomSheet
      ref={sheetRef}
      {...layoutProps}
      snapPoints={minimal ? [layoutProps.snapPoints[RECORDING_SHEET_COLLAPSED_INDEX]] : layoutProps.snapPoints}
      index={minimal ? RECORDING_SHEET_COLLAPSED_INDEX : layoutProps.index}
      enableHandlePanningGesture={!minimal}
      enableContentPanningGesture={!minimal}
      style={styles.detachedSheet}
      onChange={(index) => {
        if (!minimal) setExpanded(isRecordingSheetExpanded(index));
      }}
      onClose={onClosed}
      backgroundStyle={styles.sheetBackground}
      handleIndicatorStyle={styles.handle}
    >
      <View style={styles.content}>
        {/* Collapsed row. Stays rendered when expanded so the stop control never moves
            out from under a thumb that is already reaching for it. */}
        {/* NOT an `accessible` container. Grouping these into one element would make the
            bar a single focus target and take the Stop button out of the accessibility
            tree — stranding screen-reader users in the collapsed state with no reachable
            way to end the take, which is the one control this sheet exists to guarantee.
            Instead the decorative dot and label are hidden and the timer carries the full
            announcement, so the bar reads as exactly two stops: status, then Stop. */}
        <View style={styles.bar}>
          <View style={styles.status}>
            <View style={styles.statusLabel} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <View style={[styles.liveDot, opening && { backgroundColor: colors.textMuted }]} />
              <Text style={[type.microWide, styles.barLabel]}>{opening ? 'OPENING MIC' : 'RECORDING'}</Text>
            </View>
            <Text
              style={[type.title, styles.barTimer]}
              accessibilityLabel={recordingSheetAccessibilityLabel(durationLabel, expanded || minimal, opening)}
              // A VoiceOver swipe moves focus and never drags the sheet, so the collapsed
              // timer expands it on double-tap instead (goodparts-rmr).
              accessibilityActions={recordingSheetTimerActions(expanded || minimal, opening)}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'activate') sheetRef.current?.snapToIndex(RECORDING_SHEET_EXPANDED_INDEX);
              }}
            >
              {opening ? '…' : durationLabel}
            </Text>
          </View>
          <TouchableOpacity
            onPress={handleStop}
            style={styles.stopButton}
            activeOpacity={0.86}
            accessibilityLabel={opening ? 'Cancel recording' : 'Stop recording'}
            accessibilityRole="button"
          >
            <GoodPartsIcon name="stop" size={18} color={colors.errorText} />
            <Text style={[type.callout, styles.stopLabel]}>Stop</Text>
          </TouchableOpacity>
        </View>

        {/* Mounted only while expanded — rendering it collapsed would put its contents in
            the accessibility tree off-screen.

            This deliberately no longer reuses RecordHeroRecording. That component renders
            its own timer and its own stop orb, and the status bar above stays mounted when
            the sheet expands, so expanding showed the elapsed time TWICE and offered two
            stop controls. It also renders a transcript box that can never fill: whisper
            transcribes the whole WAV after stop, so `partialTranscript` is never populated
            during a take — see the "Transcription model" comment in
            src/services/recording.ts, which is the authority on this. What was left was a
            tall panel duplicating the bar. Expanded now adds only what the bar cannot
            show. */}
        {!minimal && expanded ? <RecordingWaveform audioLevel={audioLevel} /> : null}
        {!minimal && expanded ? (
          <BottomSheetScrollView style={styles.expanded} contentContainerStyle={styles.expandedContent}>
            {promptText ? (
              <>
                <Text style={[type.microWide, styles.promptLabel]}>{RECORDING_SHEET_PROMPT_LABEL}</Text>
                <Text style={type.title3}>
                  {promptText}
                </Text>
              </>
            ) : null}
            <Text style={[type.footnote, styles.foregroundNote]}>{opening ? RECORDING_OPENING_MESSAGE : RECORDING_SHEET_FOREGROUND_NOTE}</Text>
          </BottomSheetScrollView>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    sheetBackground: {
      backgroundColor: colors.surfaceOverlay,
      borderRadius: Radius.xl,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.hairlineStrong,
    },
    handle: {
      backgroundColor: colors.textMuted,
      width: 36,
    },
    // Detached sheets float, so they carry their own horizontal inset.
    detachedSheet: {
      marginHorizontal: Spacing.md,
    },
    content: {
      flex: 1,
      paddingHorizontal: Spacing.screenHorizontal,
    },
    bar: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    status: {
      flex: 1,
      gap: Spacing.xs,
    },
    statusLabel: {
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
    // Metrics from type.microWide; errorText keeps the live label legible (light `error` fails AA as text).
    barLabel: {
      color: colors.errorText,
    },
    barTimer: {
      fontVariant: ['tabular-nums'],
    },
    stopButton: {
      minWidth: HitTarget,
      minHeight: HitTarget,
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.sm,
      borderRadius: Radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.errorText,
      flexDirection: 'row',
      gap: Spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    stopLabel: {
      color: colors.errorText,
    },
    expanded: {
      flex: 1,
      marginTop: Spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.hairline,
    },
    expandedContent: {
      paddingVertical: Spacing.lg,
    },
    // Metrics from type.microWide.
    promptLabel: {
      color: colors.textMuted,
      marginBottom: Spacing.sm,
    },
    foregroundNote: {
      marginTop: Spacing.lg,
      color: colors.textSecondary,
    },
  });
