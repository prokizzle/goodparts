import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { useRecording } from '../recording/RecordingProvider';
import { SurfaceCard } from '../primitives';
import { RecordHeroFooter } from './recordHero/RecordHeroFooter';
import { RecordHeroIdle } from './recordHero/RecordHeroIdle';
import type { PromptOption } from './promptGenerator';
import { RECORDING_SHEET_COLLAPSED_HEIGHT } from '../recording/recordingSheetState';
import { MicrophoneAccess } from '../permissions/MicrophoneAccess';
import { recordingYieldedContent } from './recordHero/yieldedContent';

interface RecordHeroCardProps {
  recording: boolean;
  recordDisabled?: boolean;
  onPermissionGranted?: () => void;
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
  recordDisabled = false,
  onPermissionGranted,
  error,
  hint,
  promptOptions,
  promptIndex,
  onPromptIndexChange,
  onPress,
  onRecordFree,
  onDismissPrompt,
}: RecordHeroCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  // The CAPTURED prompt, from the provider, not the card's current selection. The pool
  // shifts under a live take (usePromptSync, GOO-318), so a live read can echo a prompt
  // the take is not answering while the sheet shows the right one (GOO-370).
  const { activePromptText, takeInFlight } = useRecording();
  const yielded = recordingYieldedContent(activePromptText, takeInFlight && !recording);
  return (
    <SurfaceCard style={styles.recordHero}>
      {recording || takeInFlight ? (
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
          <Text style={[type.sectionEyebrow, { color: colors.textSecondary }]} numberOfLines={1}>
            {yielded.eyebrow}
          </Text>
          <Text style={styles.yieldedBody} numberOfLines={3}>
            {yielded.body}
          </Text>
        </View>
      ) : (
        // The hero returns to idle the instant capture stops — transcription now
        // runs in the background and shows per-card in the feed (no blocking state).
        <RecordHeroIdle
          recordDisabled={recordDisabled}
          options={promptOptions}
          index={promptIndex}
          onIndexChange={onPromptIndexChange}
          onPress={onPress}
          onRecordFree={onRecordFree}
          onDismissPrompt={onDismissPrompt}
        />
      )}
      {recordDisabled && !recording ? (
        <MicrophoneAccess onGranted={onPermissionGranted} />
      ) : <RecordHeroFooter error={error} hint={hint} />}
    </SurfaceCard>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    // Reserves exactly the docked sheet's height while the hero yields to it, so the
    // feed does not jump as a take starts and stops. Shared constant rather than a
    // matching literal — duplicated, the two silently drift apart.
    recordYielded: {
      minHeight: RECORDING_SHEET_COLLAPSED_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Spacing.sm,
    },
    yieldedBody: {
      ...type.title3,
      textAlign: 'center',
      marginTop: Spacing.sm,
    },
    // The two decorative accent / selfEnergy colour washes that sat behind the card
    // are gone (baseline-ui: no gradient-like washes); the card is its plain surface.
    recordHero: {
      marginHorizontal: Spacing.xl,
      marginTop: Spacing.xl,
      padding: Spacing.xl,
      borderRadius: Radius.xxl,
      backgroundColor: colors.surfaceCard,
    },
  });
