import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useRecording } from '../recording/RecordingProvider';
import { Typography } from '../../design-tokens/typography';
import { SurfaceCard } from '../primitives';
import { RecordHeroFooter } from './recordHero/RecordHeroFooter';
import { RecordHeroIdle } from './recordHero/RecordHeroIdle';
import type { PromptOption } from './promptGenerator';
import { RECORDING_SHEET_COLLAPSED_HEIGHT } from '../recording/recordingSheetState';
import { recordingYieldedContent } from './recordHero/yieldedContent';

interface RecordHeroCardProps {
  recording: boolean;
  error?: string | null;
  hint?: string | null;
  /** Swipeable prompt options for the idle card (GOO-316). */
  promptOptions: PromptOption[];
  /** The selected option index. */
  promptIndex: number;
  /** Change the selected option (swipe). */
  onPromptIndexChange: (index: number) => void;
  /** Record the shown prompt (mic) — also the stop toggle while recording. */
  onPress: () => void;
  /** Record a free, prompt-less entry ("or just speak freely"). */
  onRecordFree: () => void;
  /** Retire a server prompt the user does not want asked again (GOO-392). */
  onDismissPrompt?: (promptId: string) => void;
}

export function RecordHeroCard({
  recording,
  error,
  hint,
  promptOptions,
  promptIndex,
  onPromptIndexChange,
  onPress,
  onRecordFree,
  onDismissPrompt,
}: RecordHeroCardProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  // The CAPTURED prompt, from the provider, not the card's current selection. The pool
  // shifts under a live take (usePromptSync, GOO-318), so a live read can echo a prompt
  // the take is not answering while the sheet shows the right one (GOO-370).
  const { activePromptText } = useRecording();
  const yielded = recordingYieldedContent(activePromptText);
  return (
    <SurfaceCard style={styles.recordHero}>
      <View style={styles.recordWashOne} />
      <View style={styles.recordWashTwo} />
      {recording ? (
        // The hero yields while a take is live: RecordingSheet owns the recording UI
        // app-wide now, so rendering it here too would put two live timers and two stop
        // buttons on the journal tab. The sheet is docked above the tab bar and stays
        // reachable from every screen, which the hero never was.
        //
        // Yielding the CONTROLS is not the same as yielding the space, though, and for a
        // while this was an empty box of exactly the sheet's height — reserved so the feed
        // does not jump, and reading as a broken card (GOO-370). It now carries the one
        // thing the sheet cannot show while collapsed: what the take is about.
        <View style={styles.recordYielded}>
          <Text style={[Typography.sectionEyebrow, { color: colors.textSecondary }]}>
            {yielded.eyebrow}
          </Text>
          <Text style={styles.yieldedBody}>{yielded.body}</Text>
        </View>
      ) : (
        // The hero returns to idle the instant capture stops — transcription now
        // runs in the background and shows per-card in the feed (no blocking state).
        <RecordHeroIdle
          options={promptOptions}
          index={promptIndex}
          onIndexChange={onPromptIndexChange}
          onPress={onPress}
          onRecordFree={onRecordFree}
          onDismissPrompt={onDismissPrompt}
        />
      )}
      <RecordHeroFooter error={error} hint={hint} />
    </SurfaceCard>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // Reserves exactly the docked sheet's height while the hero yields to it, so the
    // feed does not jump as a take starts and stops. Shared constant rather than a
    // matching literal — duplicated, the two silently drift apart.
    recordYielded: {
      minHeight: RECORDING_SHEET_COLLAPSED_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 8,
    },
    yieldedBody: {
      fontFamily: Typography.title2.fontFamily,
      fontSize: 17,
      lineHeight: 23,
      color: colors.textPrimary,
      textAlign: 'center',
      marginTop: 6,
    },
    recordHero: {
      position: 'relative',
      overflow: 'hidden',
      marginHorizontal: 18,
      marginTop: 20,
      padding: 20,
      borderRadius: 22,
      backgroundColor: colors.surfaceCard,
    },
    recordWashOne: {
      position: 'absolute',
      top: -54,
      left: -42,
      width: 180,
      height: 180,
      borderRadius: 90,
      backgroundColor: `${colors.accent}24`,
    },
    recordWashTwo: {
      position: 'absolute',
      right: -56,
      bottom: -70,
      width: 190,
      height: 190,
      borderRadius: 95,
      backgroundColor: `${colors.selfEnergy}20`,
    },
  });
