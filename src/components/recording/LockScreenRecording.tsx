import React, { useMemo } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { useAnnounceOnEnter } from '../../hooks/useAnnounceOnEnter';
import { useFailedSaveAnnouncement } from '../../hooks/useFailedSaveAnnouncement';
import { useLockScreenTake } from '../../hooks/useLockScreenTake';
import { useTheme } from '../../theme/ThemeContext';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { InlineError } from '../primitives/InlineError';
import { LOCK_SCREEN_SAVE_FAILED_MESSAGE, LOCK_SCREEN_SAVED_MESSAGE, lockScreenTakeControl } from './lockScreenTake';

/**
 * The stop control for a take still running behind the App Lock screen (GOO-738). It shows the
 * take's status, elapsed time and a stop, and never the prompt or any journal text: the app is
 * locked. Mount it inside the lock view only; see useLockScreenTake for why.
 */
export function LockScreenRecording({ onSavingChange }: { onSavingChange: (saving: boolean) => void }) {
  const { colors, type } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { take, stop } = useLockScreenTake(onSavingChange);
  const control = lockScreenTakeControl(take);
  const failure = take.phase === 'failed' ? take.message ?? LOCK_SCREEN_SAVE_FAILED_MESSAGE : null;
  // Spoken because the result replaces the control the user just pressed.
  useAnnounceOnEnter(take.phase === 'saved', LOCK_SCREEN_SAVED_MESSAGE);
  // A failure is spoken on both platforms, and only while the app is in the foreground: a take
  // stopped by leaving the app settles while it is away, so the error row has no live region,
  // which would read it into the background (GOO-753).
  useFailedSaveAnnouncement(failure === null ? 0 : 1, { error: failure, takeInFlight: false, reflectModalOpen: false });

  if (failure !== null) {
    return <InlineError message={failure} style={styles.result} liveRegion={false} />;
  }
  if (take.phase === 'saved') {
    return (
      <View style={styles.result}>
        {take.message ? <Text style={[type.footnote, styles.resultText, { color: colors.textSecondary }]}>{take.message}</Text> : null}
        <Text style={[type.footnote, styles.resultText, { color: colors.textSecondary }]}>{LOCK_SCREEN_SAVED_MESSAGE}</Text>
      </View>
    );
  }
  if (!control) return null;

  return (
    <View style={styles.card}>
      {/* Not an `accessible` container, as in RecordingSheet: grouping would take the stop out
          of the accessibility tree. The dot and label are decorative; the timer speaks. */}
      <View style={styles.bar}>
        <View style={styles.status}>
          <View style={styles.statusLabel} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <View style={[styles.liveDot, !control.capturing && { backgroundColor: colors.textMuted }]} />
            <Text style={[type.microWide, styles.label]}>{control.status}</Text>
          </View>
          <Text style={[type.title, styles.timer]} accessibilityLabel={control.timerAccessibilityLabel}>
            {control.timerLabel}
          </Text>
        </View>
        <TouchableOpacity
          onPress={stop}
          disabled={control.busy}
          style={[styles.stopButton, control.busy && styles.busy]}
          activeOpacity={0.86}
          accessibilityLabel={control.buttonAccessibilityLabel}
          accessibilityRole="button"
          accessibilityState={{ busy: control.busy, disabled: control.busy }}
        >
          <GoodPartsIcon name="stop" size={18} color={colors.errorText} />
          <Text style={[type.callout, styles.label]}>{control.buttonLabel}</Text>
        </TouchableOpacity>
      </View>
      {take.message ? <Text style={[type.footnote, { color: colors.textSecondary }]}>{take.message}</Text> : null}
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    card: {
      alignSelf: 'stretch',
      marginTop: Spacing.xxl,
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.md,
      gap: Spacing.sm,
      borderRadius: Radius.lg,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.hairlineStrong,
      backgroundColor: colors.surfaceOverlay,
    },
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    status: {
      flex: 1,
      gap: Spacing.xs,
    },
    statusLabel: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
    },
    liveDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
      backgroundColor: colors.error,
    },
    // errorText rather than error: the light `error` fails AA as text (see RecordingSheet).
    label: {
      color: colors.errorText,
    },
    timer: {
      fontVariant: ['tabular-nums'],
    },
    stopButton: {
      minWidth: HitTarget,
      minHeight: HitTarget,
      paddingHorizontal: Spacing.lg,
      paddingVertical: Spacing.sm,
      borderRadius: Radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.errorText,
      flexDirection: 'row',
      gap: Spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
    },
    busy: {
      opacity: 0.6,
    },
    result: {
      alignSelf: 'stretch',
      marginTop: Spacing.xxl,
      gap: Spacing.xs,
    },
    resultText: {
      textAlign: 'center',
    },
  });
