import { StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';

interface InlineErrorProps {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  style?: StyleProp<ViewStyle>;
  /** False for a row that can appear while the app is away, which a live region would read into
   *  the background; its screen then announces it on return instead (GOO-753). */
  liveRegion?: boolean;
}

/**
 * One line of error copy in `errorText` (legible where `error` is not), with an
 * optional Retry. The row is an alert + polite live region, so it is announced
 * when it appears rather than waiting to be found (on Android; see `liveRegion`).
 */
export function InlineError({ message, onRetry, retryLabel = 'Retry', style, liveRegion = true }: InlineErrorProps) {
  const { colors, type } = useTheme();
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion={liveRegion ? 'polite' : undefined}
      style={[styles.row, style]}
    >
      <Text style={[type.footnote, styles.message, { color: colors.errorText }]}>{message}</Text>
      {onRetry ? (
        <TouchableOpacity
          activeOpacity={ActiveOpacity}
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel={retryLabel}
          style={styles.retry}
        >
          <Text style={[type.captionBold, { color: colors.errorText }]}>{retryLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  message: { flex: 1 },
  retry: {
    minHeight: HitTarget,
    minWidth: HitTarget,
    paddingHorizontal: Spacing.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
