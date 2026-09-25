import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { GoodPartsIcon, GoodPartsIconName } from '../GoodPartsIcon';

interface EmptyPromptProps {
  text: string;
  /** No default: the mic says the prompt is a record control, and only the caller knows whether
   *  it is (emptyPromptIcon). */
  icon: GoodPartsIconName;
  /**
   * Swaps the icon for a small ActivityIndicator while a load is in flight
   * (GOO-441), so the prompt reads as progress rather than a static glyph.
   * Pair with no onPress — a loading state has no action to offer.
   */
  busy?: boolean;
  /** Announced by the spinner. A prop, not a constant, because this primitive is
   *  shared — a non-journal surface reusing `busy` must not announce the journal. */
  busyLabel?: string;
  /**
   * Omit for a purely informational prompt. It then renders as plain text rather
   * than a button, so a screen reader does not offer an action that isn't there.
   */
  onPress?: () => void;
}

export function EmptyPrompt({ text, icon, busy, busyLabel = 'Loading', onPress }: EmptyPromptProps) {
  const { colors } = useTheme();
  const body = (
    <>
      {busy ? (
        // The label speaks for the spinner (the GoodPartsIcon it replaces is
        // accessibilityElementsHidden), so VoiceOver hears what the wait is for
        // instead of a bare "in progress".
        <ActivityIndicator
          size="small"
          color={colors.textMuted}
          accessibilityLabel={busyLabel}
        />
      ) : (
        <GoodPartsIcon name={icon} size={15} color={colors.textMuted} />
      )}
      <Text style={[styles.emptyPromptText, { color: colors.textSecondary }]}>{text}</Text>
    </>
  );

  // `busy` wins over onPress at runtime: a loading state must never be a button.
  // Runtime rather than a discriminated union because the journal computes busy
  // (`entries.length === 0 && isLoading`) — a boolean expression cannot narrow a
  // union at the call site, so the type-level version would force casts there
  // while proving nothing. This line is the whole contract.
  // hairlineStrong resolves per theme; the old light-only rgba ring vanished in dark.
  const frame = [styles.emptyPrompt, { borderColor: colors.hairlineStrong }];
  if (busy || !onPress) return <View style={frame}>{body}</View>;

  return (
    <TouchableOpacity
      onPress={onPress}
      style={frame}
      activeOpacity={0.74}
      accessibilityRole="button"
    >
      {body}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  emptyPrompt: {
    minHeight: HitTarget,
    marginHorizontal: Spacing.screenHorizontal,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  emptyPromptText: {
    flex: 1,
    fontSize: 13.5,
    lineHeight: 19,
  },
});
