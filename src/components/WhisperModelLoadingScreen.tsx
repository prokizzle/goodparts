import { StyleSheet, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import type { WhisperPrepPhase } from '../hooks/useWhisperModelPreparation';
import { whisperLoadTitle, whisperLoadDetail, clampedPercent } from './whisperLoadCopy';
import { LoadingMark } from './whisperLoading/LoadingMark';
import { LoadingHeader } from './whisperLoading/LoadingHeader';
import { LoadingProgress } from './whisperLoading/LoadingProgress';
import { LoadingRetry } from './whisperLoading/LoadingRetry';

interface Props {
  phase: Exclude<WhisperPrepPhase, 'idle' | 'ready'>;
  progress: number;
  error?: string;
  onRetry: () => void;
}

export function WhisperModelLoadingScreen({ phase, progress, error, onRetry }: Props) {
  const { colors } = useTheme();
  const percent = clampedPercent(progress);
  const isError = phase === 'error';
  const title = whisperLoadTitle(isError);
  const detail = whisperLoadDetail(phase, error);

  return (
    <View style={[styles.root, { backgroundColor: colors.background }]}>
      <View style={styles.content}>
        <LoadingMark isError={isError} />
        <LoadingHeader title={title} detail={detail} />
        {!isError && <LoadingProgress phase={phase} percent={percent} />}
        {isError && <LoadingRetry onRetry={onRetry} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  content: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
  },
});
