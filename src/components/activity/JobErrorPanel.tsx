import { useState } from 'react';
import * as Sentry from '@sentry/react-native';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useJournalStore } from '../../store/journalStore';
import { PipelineJob } from '../../data/pipeline';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { InlineError } from '../primitives/InlineError';
import { retryOutcome } from '../../services/reanalyzeGate';

/** Shown when a retry failed for any reason other than the daily allowance. */
const RETRY_GENERIC_MESSAGE = 'Retry failed. Please try again.';

interface JobErrorPanelProps {
  job: PipelineJob;
}

export function JobErrorPanel({ job }: JobErrorPanelProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const retryEntry = useJournalStore((s) => s.retryEntry);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const handleRetry = async () => {
    if (retrying) return;
    setRetrying(true);
    setRetryError(null);
    try {
      await retryEntry(job.id);
    } catch (err) {
      // A spent daily allowance is the server refusing on purpose, not a fault: it gets its
      // own copy and stays out of Sentry (GOO-659). The raw error text no longer reaches the
      // card either — it carried the bare `reanalyze_daily_quota_exceeded [code=P0001]`.
      const outcome = retryOutcome(err, RETRY_GENERIC_MESSAGE);
      if (outcome.report) {
        Sentry.captureException(err, {
          tags: {
            module: 'entry',
            phase: 'retry',
            operation: 'entry_detail_retry',
            flow: 'entryDetail',
          },
        });
      }
      // Shown in the card, under the button that failed — not a system Alert.
      setRetryError(outcome.message);
    } finally {
      setRetrying(false);
    }
  };

  return (
    <View style={styles.errorCard}>
      <Text style={[type.footnote, styles.errorText]}>{job.error ?? 'Processing did not complete.'}</Text>
      <TouchableOpacity
        onPress={handleRetry}
        disabled={retrying}
        style={[styles.retryBtn, retrying && styles.retryBtnDisabled]}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityState={{ busy: retrying, disabled: retrying }}
      >
        {retrying ? (
          <Text style={styles.retryText}>Retrying…</Text>
        ) : (
          <View style={styles.retryContent}>
            <GoodPartsIcon name="refresh" size={14.5} color={colors.textOnPrimary} />
            <Text style={styles.retryText}>Try again</Text>
          </View>
        )}
      </TouchableOpacity>
      {retryError ? <InlineError message={retryError} style={styles.inlineError} /> : null}
    </View>
  );
}

const makeStyles = (c: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    errorCard: {
      marginTop: Spacing.md,
      borderRadius: Radius.xl,
      padding: Spacing.lg,
      // Error tints from the theme: 0x14 ≈ 8%, 0x38 ≈ 22% (the old rgba alphas).
      backgroundColor: `${c.error}14`,
      borderWidth: 1,
      borderColor: `${c.error}38`,
    },
    errorText: { lineHeight: 20, color: c.errorText },
    // No coloured glow: the error fill already carries the emphasis.
    retryBtn: {
      marginTop: Spacing.md,
      minHeight: HitTarget,
      borderRadius: Radius.md,
      backgroundColor: c.error,
      alignItems: 'center',
      justifyContent: 'center',
    },
    retryBtnDisabled: { opacity: 0.6 },
    retryContent: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    // Same GOO-437 Layer B fix as JobDonePanel: '#fff' on the dark error fill was 3.03:1.
    retryText: { color: c.textOnPrimary, fontFamily: FontFamilies.sansBold, fontWeight: '600', fontSize: 14.5 },
    inlineError: { marginTop: Spacing.sm },
  });
