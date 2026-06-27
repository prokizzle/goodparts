import { StyleSheet, Text, View } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { whisperProgressLabel } from '../whisperLoadCopy';

interface Props {
  phase: string;
  percent: number;
}

export function LoadingProgress({ phase, percent }: Props) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <View style={styles.progressGroup}>
      <View style={styles.progressTrack}>
        <View style={[styles.progressFill, { width: `${percent}%` }]} />
      </View>
      <Text style={styles.progressLabel}>
        {whisperProgressLabel(phase, percent)}
      </Text>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    progressGroup: {
      width: '100%',
      marginTop: 26,
    },
    progressTrack: {
      height: 8,
      borderRadius: 4,
      overflow: 'hidden',
      backgroundColor: colors.surface,
    },
    progressFill: {
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.primary,
    },
    progressLabel: {
      ...Typography.captionBold,
      color: colors.textSecondary,
      textAlign: 'center',
      marginTop: 10,
    },
  });
