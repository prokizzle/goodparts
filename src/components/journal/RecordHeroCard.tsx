import { StyleSheet, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { SurfaceCard } from '../primitives';
import { RecordHeroFooter } from './recordHero/RecordHeroFooter';
import { RecordHeroIdle } from './recordHero/RecordHeroIdle';
import type { PromptOption } from './promptGenerator';
import { RECORDING_SHEET_COLLAPSED_HEIGHT } from '../recording/recordingSheetState';

interface RecordHeroCardProps {
  recording: boolean;
  durationLabel: string;
  partialTranscript?: string;
  error?: string | null;
  hint?: string | null;
  /** The gentle prompt shown as the card's context (server prompt or fallback). */
  promptText: string;
  /** True when `promptText` is a real server prompt (vs the fallback nudge). */
  isServerPrompt: boolean;
  /** True when the in-flight take was started via "Just speak freely" — the
   *  recording card then shows no prompt, since a free entry answers none. */
  recordingIsFree: boolean;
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
}

export function RecordHeroCard({
  recording,
  durationLabel,
  partialTranscript,
  error,
  hint,
  promptText,
  isServerPrompt,
  recordingIsFree,
  promptOptions,
  promptIndex,
  onPromptIndexChange,
  onPress,
  onRecordFree,
}: RecordHeroCardProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <SurfaceCard style={styles.recordHero}>
      <View style={styles.recordWashOne} />
      <View style={styles.recordWashTwo} />
      {recording ? (
        // The hero yields while a take is live: RecordingSheet owns the recording UI
        // app-wide now, so rendering it here too would put two live timers and two stop
        // buttons on the journal tab. The sheet is docked above the tab bar and stays
        // reachable from every screen, which the hero never was.
        <View style={styles.recordYielded} />
      ) : (
        // The hero returns to idle the instant capture stops — transcription now
        // runs in the background and shows per-card in the feed (no blocking state).
        <RecordHeroIdle
          options={promptOptions}
          index={promptIndex}
          onIndexChange={onPromptIndexChange}
          onPress={onPress}
          onRecordFree={onRecordFree}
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
