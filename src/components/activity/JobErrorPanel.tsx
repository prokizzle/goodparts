import { useState } from 'react';
import * as Sentry from '@sentry/react-native';
import { View, Text, TouchableOpacity, Alert, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useJournalStore } from '../../store/journalStore';
import { PipelineJob } from '../../data/pipeline';
import { GoodPartsIcon } from '../GoodPartsIcon';

interface JobErrorPanelProps {
  job: PipelineJob;
}

export function JobErrorPanel({ job }: JobErrorPanelProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  const retryEntry = useJournalStore((s) => s.retryEntry);
  const [retrying, setRetrying] = useState(false);

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    try {
      await retryEntry(job.id);
    } catch (err) {
      Sentry.captureException(err, {
        tags: {
          module: 'entry',
          phase: 'retry',
          operation: 'entry_detail_retry',
          flow: 'entryDetail',
        },
      });
      Alert.alert('Retry failed', err instanceof Error ? err.message : 'Please try again.');
    } finally {
      setRetrying(false);
    }
  };

  return (
    <View style={styles.errorCard}>
      <Text style={styles.errorText}>{job.error ?? 'Processing did not complete.'}</Text>
      <TouchableOpacity
        onPress={handleRetry}
        disabled={retrying}
        style={[styles.retryBtn, retrying && styles.retryBtnDisabled]}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityState={{ busy: retrying }}
      >
        {retrying ? (
          <Text style={styles.retryText}>Retrying…</Text>
        ) : (
          <View style={styles.retryContent}>
            <GoodPartsIcon name="refresh" size={14.5} color="#fff" />
            <Text style={styles.retryText}>Try again</Text>
          </View>
        )}
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    errorCard: {
      marginTop: 12,
      borderRadius: Radius.xl,
      padding: 16,
      backgroundColor: 'rgba(196,91,74,0.08)',
      borderWidth: 1,
      borderColor: 'rgba(196,91,74,0.22)',
    },
    errorText: { fontSize: 13.5, lineHeight: 20, color: '#9a3f31' },
    retryBtn: {
      marginTop: 13,
      height: 44,
      borderRadius: Radius.md,
      backgroundColor: c.error,
      alignItems: 'center',
      justifyContent: 'center',
      shadowColor: c.error,
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.3,
      shadowRadius: 10,
    },
    retryBtnDisabled: { opacity: 0.6 },
    retryContent: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    // Same GOO-437 Layer B fix as JobDonePanel: '#fff' on the dark error fill was 3.03:1.
    retryText: { color: c.textOnPrimary, fontFamily: FontFamilies.sansBold, fontWeight: '600', fontSize: 14.5 },
  });
