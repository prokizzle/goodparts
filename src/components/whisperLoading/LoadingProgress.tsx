import { StyleSheet, Text, View } from 'react-native';
import { Colors } from '../../design-tokens/colors';
import { Typography } from '../../design-tokens/typography';
import { whisperProgressLabel } from '../whisperLoadCopy';

interface Props {
  phase: string;
  percent: number;
}

export function LoadingProgress({ phase, percent }: Props) {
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

const styles = StyleSheet.create({
  progressGroup: {
    width: '100%',
    marginTop: 26,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    backgroundColor: Colors.surface,
  },
  progressFill: {
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
  progressLabel: {
    ...Typography.captionBold,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 10,
  },
});
