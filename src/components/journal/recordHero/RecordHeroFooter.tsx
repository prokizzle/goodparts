import { StyleSheet, Text } from 'react-native';
import { useTheme } from '../../../theme/ThemeContext';

interface RecordHeroFooterProps {
  error?: string | null;
  hint?: string | null;
}

export function RecordHeroFooter({ error, hint }: RecordHeroFooterProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  if (error) {
    return <Text style={styles.errorText}>{error}</Text>;
  }
  if (hint) {
    return <Text style={styles.hintText}>{hint}</Text>;
  }
  return null;
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    errorText: {
      marginTop: 12,
      fontSize: 12,
      lineHeight: 17,
      color: c.error,
      textAlign: 'center',
    },
    // GOO-438: 12px informational hint — accentDeep measured 2.82:1 on light
    // surfaces, so it reads in accentText.
    hintText: {
      marginTop: 12,
      fontSize: 12,
      lineHeight: 17,
      color: c.accentText,
      textAlign: 'center',
    },
  });
