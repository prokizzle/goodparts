import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Colors } from '../design-tokens/colors';
import { Typography } from '../design-tokens/typography';
import type { WhisperPrepPhase } from '../hooks/useWhisperModelPreparation';

interface Props {
  phase: Exclude<WhisperPrepPhase, 'idle' | 'ready'>;
  progress: number;
  error?: string;
  onRetry: () => void;
}

const MODEL_SIZE_LABEL = '488 MB';

export function WhisperModelLoadingScreen({ phase, progress, error, onRetry }: Props) {
  const clampedProgress = Math.min(Math.max(progress, 0), 1);
  const percent = Math.round(clampedProgress * 100);
  const isError = phase === 'error';
  const title = isError ? 'Could not prepare voice model' : 'Preparing voice model';
  const detail = (() => {
    if (isError) return error || 'The download could not finish.';
    if (phase === 'checking') return 'Checking local model cache.';
    if (phase === 'initializing') return 'Loading the local model.';
    return `Downloading ${MODEL_SIZE_LABEL} for on-device transcription.`;
  })();

  return (
    <View style={styles.root}>
      <View style={styles.content}>
        <View style={styles.mark}>
          {isError ? (
            <Text style={styles.markText}>!</Text>
          ) : (
            <ActivityIndicator color={Colors.primary} />
          )}
        </View>
        <Text style={styles.eyebrow}>VOICE MODEL</Text>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.detail}>{detail}</Text>
        {!isError && (
          <View style={styles.progressGroup}>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${percent}%` }]} />
            </View>
            <Text style={styles.progressLabel}>
              {phase === 'downloading' ? `${percent}%` : 'Loading'}
            </Text>
          </View>
        )}
        {isError && (
          <TouchableOpacity style={styles.retryButton} activeOpacity={0.8} onPress={onRetry}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  content: {
    width: '100%',
    maxWidth: 360,
    alignItems: 'center',
  },
  mark: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceCard,
    borderWidth: 0.5,
    borderColor: Colors.hairline,
    marginBottom: 18,
  },
  markText: {
    fontFamily: Typography.headline.fontFamily,
    fontSize: 20,
    fontWeight: '600',
    color: Colors.error,
  },
  eyebrow: {
    ...Typography.sectionEyebrow,
    color: Colors.textSecondary,
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  title: {
    ...Typography.title,
    textAlign: 'center',
  },
  detail: {
    ...Typography.subheadline,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 10,
    maxWidth: 300,
  },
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
  retryButton: {
    minWidth: 132,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.primary,
    marginTop: 24,
  },
  retryText: {
    ...Typography.headline,
    color: Colors.textOnPrimary,
  },
});
