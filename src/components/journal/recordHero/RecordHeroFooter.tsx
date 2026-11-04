import { StyleSheet, Text } from 'react-native';
import { Spacing } from '../../../design-tokens/spacing';
import { MicrophoneAccess } from '../../permissions/MicrophoneAccess';
import { useTheme } from '../../../theme/ThemeContext';
import { MIC_DENIED_ERROR } from '../../../services/recordingFlowMessages';

interface RecordHeroFooterProps {
  error?: string | null;
  hint?: string | null;
  /** Lines the text up with the control above it: `center` under a centred or full-width one,
   *  `start` under one at the leading edge, such as a prompt card's Record pill. */
  align?: 'center' | 'start';
}

/** Sits under the control that raised it, so a recording error or hint is shown next to
 *  the action that raised it. The error is not a live region: a failed start is spoken by
 *  useBlockedStartAnnouncement, or by RecordingProvider once the screen that tapped has gone
 *  (useOrphanedStartAnnouncement), and a failed save by RecordingProvider
 *  (useFailedSaveAnnouncement). A live region read both a second time on Android (GOO-732). */
export function RecordHeroFooter({ error, hint, align = 'center' }: RecordHeroFooterProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const alignment = align === 'start' ? styles.alignStart : null;
  if (error === MIC_DENIED_ERROR) return <MicrophoneAccess />;
  if (error) {
    return (
      <Text style={[styles.errorText, alignment]} accessibilityRole="alert">
        {error}
      </Text>
    );
  }
  if (hint) {
    return <Text style={[styles.hintText, alignment]}>{hint}</Text>;
  }
  return null;
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors'], type: ReturnType<typeof useTheme>['type']) =>
  StyleSheet.create({
    // errorText, not error: `error` is the fill colour and fails AA as copy.
    errorText: {
      ...type.caption,
      marginTop: Spacing.md,
      color: c.errorText,
      textAlign: 'center',
    },
    // GOO-438: 12px informational hint — accentDeep measured 2.82:1 on light
    // surfaces, so it reads in accentText.
    hintText: {
      ...type.caption,
      marginTop: Spacing.md,
      color: c.accentText,
      textAlign: 'center',
    },
    alignStart: {
      textAlign: 'left',
    },
  });
