import { useContext, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { HitTarget, Radius, Spacing } from '../../../design-tokens/spacing';
import { ActiveOpacity } from '../../../design-tokens/interaction';
import { FontFamilies } from '../../../design-tokens/typography';
import { useTheme } from '../../../theme/ThemeContext';
import { InlineError } from '../../primitives/InlineError';
import { useAnnounceError } from '../../../hooks/useAnnounceError';
import { actionErrorText } from './needsYouCopy';
import { NeedsYouActedContext } from './needsYouFocus';

export interface DecisionAction {
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
}

interface DecisionCardProps {
  /** The two names, or the part and its suggested name: one text node for a screen reader. */
  title: ReactNode;
  /** The title's spoken form, when the visual one leans on punctuation or a muted joining word. */
  titleLabel: string;
  reason: string | null;
  note: string;
  provenance: ReactNode;
  error: string | null;
  /** Shown under the error, e.g. the collection switch after a refused send (GOO-918). */
  errorAside?: ReactNode;
  online: boolean;
  busy: 'primary' | 'dismiss' | null;
  primary: DecisionAction;
  dismiss: DecisionAction;
}

/**
 * One "Needs you" decision (GOO-941). Reading order is the visual order: names, the model's
 * reason, what the action does, where it came from, then the actions, primary first. The card
 * is not one accessible element, so each action stays separately focusable. Calm by design:
 * the surface and an accent hairline, as the Home banner for the same prompt, and no alarm
 * colour; only an error uses the error ink. No fixed heights or line clamps: this is the place
 * the whole reason is read, so Dynamic Type grows the card and the actions wrap.
 */
export function DecisionCard({
  title,
  titleLabel,
  reason,
  note,
  provenance,
  error,
  errorAside,
  online,
  busy,
  primary,
  dismiss,
}: DecisionCardProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors);
  const markActed = useContext(NeedsYouActedContext);
  const disabled = busy !== null;
  const errorText = error ? actionErrorText(error, online) : null;
  useAnnounceError(errorText);
  const act = (run: () => void) => () => {
    markActed();
    run();
  };
  return (
    <View style={styles.card}>
      <Text style={[type.headline, styles.title]} accessibilityLabel={titleLabel}>
        {title}
      </Text>
      {reason ? (
        <Text style={[type.callout, styles.reason]}>
          {reason}
        </Text>
      ) : null}
      <Text style={[type.footnote, styles.note]}>{note}</Text>
      {provenance}
      {errorText ? <InlineError message={errorText} style={styles.error} /> : null}
      {errorAside ? <View style={styles.error}>{errorAside}</View> : null}
      <View style={styles.actions}>
        <TouchableOpacity
          onPress={act(primary.onPress)}
          disabled={disabled}
          style={[styles.primaryBtn, disabled && styles.disabled]}
          activeOpacity={ActiveOpacity}
          accessibilityRole="button"
          accessibilityLabel={primary.accessibilityLabel}
          accessibilityState={{ disabled, busy: busy === 'primary' }}
        >
          {busy === 'primary' ? (
            <ActivityIndicator size="small" color={colors.textOnPrimary} />
          ) : (
            <Text style={styles.primaryText}>{primary.label}</Text>
          )}
        </TouchableOpacity>
        <TouchableOpacity
          onPress={act(dismiss.onPress)}
          disabled={disabled}
          style={[styles.dismissBtn, disabled && styles.disabled]}
          activeOpacity={ActiveOpacity}
          accessibilityRole="button"
          accessibilityLabel={dismiss.accessibilityLabel}
          accessibilityState={{ disabled, busy: busy === 'dismiss' }}
        >
          {busy === 'dismiss' ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : (
            <Text style={styles.dismissText}>{dismiss.label}</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    card: {
      padding: Spacing.lg,
      borderRadius: Radius.xl,
      backgroundColor: colors.surfaceCard,
      borderWidth: 1,
      borderColor: colors.accent + '33',
    },
    title: { color: colors.textPrimary },
    reason: { marginTop: Spacing.sm, color: colors.textSecondary },
    note: { marginTop: Spacing.sm, color: colors.textSecondary },
    error: { marginTop: Spacing.md },
    actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.lg },
    primaryBtn: {
      minWidth: 84,
      minHeight: HitTarget,
      paddingHorizontal: Spacing.xl,
      paddingVertical: Spacing.sm,
      borderRadius: Radius.pill,
      backgroundColor: colors.accentDeep,
      alignItems: 'center',
      justifyContent: 'center',
    },
    // GOO-437: on-accentDeep ink — textOnPrimary flips per palette.
    primaryText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '700', color: colors.textOnPrimary },
    dismissBtn: { minHeight: HitTarget, paddingHorizontal: Spacing.sm, justifyContent: 'center' },
    dismissText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600', color: colors.textSecondary },
    disabled: { opacity: 0.5 },
  });
