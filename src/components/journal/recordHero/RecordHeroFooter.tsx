import { StyleSheet, Text } from 'react-native';
import { Spacing } from '../../../design-tokens/spacing';
import { MicrophoneAccess } from '../../permissions/MicrophoneAccess';
import { useTheme } from '../../../theme/ThemeContext';

interface RecordHeroFooterProps {
  error?: string | null;
  hint?: string | null;
}

/** Sits under the control that raised it, so a recording error or hint is shown next to
 *  the action that raised it. The error is announced as an alert when it appears. */
export function RecordHeroFooter({ error, hint }: RecordHeroFooterProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  if (error === 'Microphone permission denied') return <MicrophoneAccess />;
  if (error) {
    return (
      <Text style={styles.errorText} accessibilityRole="alert" accessibilityLiveRegion="polite">
        {error}
      </Text>
    );
  }
  if (hint) {
    return <Text style={styles.hintText}>{hint}</Text>;
  }
  return null;
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    // errorText, not error: `error` is the fill colour and fails AA as copy.
    errorText: {
      marginTop: Spacing.md,
      fontSize: 12,
      lineHeight: 17,
      color: c.errorText,
      textAlign: 'center',
    },
    // GOO-438: 12px informational hint — accentDeep measured 2.82:1 on light
    // surfaces, so it reads in accentText.
    hintText: {
      marginTop: Spacing.md,
      fontSize: 12,
      lineHeight: 17,
      color: c.accentText,
      textAlign: 'center',
    },
  });
