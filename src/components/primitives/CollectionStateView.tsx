import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius } from '../../design-tokens/spacing';
import { Tracking } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';

interface CollectionStateViewProps {
  isLoading: boolean;
  error: string | null;
  emptyText: string;
  onRetry: () => void;
}

/**
 * The body a list screen renders when it has no live items: a loading spinner,
 * a retryable error, or a genuine empty state. Never substitutes demo data.
 */
export function CollectionStateView({ isLoading, error, emptyText, onRetry }: CollectionStateViewProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  if (isLoading) {
    return (
      <View style={styles.container}>
        {/* GOO-438: the spinner is a status graphic paired with "Loading…" —
            accentText (WCAG 1.4.11 needs 3:1; accent was 2.37:1 on light bg). */}
        <ActivityIndicator color={colors.accentText} />
        <Text style={styles.body}>Loading…</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Couldn’t load your data</Text>
        <Text style={styles.body}>Check your connection and try again.</Text>
        <TouchableOpacity activeOpacity={ActiveOpacity} onPress={onRetry} style={styles.retry} accessibilityRole="button">
          <Text style={styles.retryText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.body}>{emptyText}</Text>
    </View>
  );
}

/**
 * Non-blocking banner shown above an already-populated list when a background
 * refresh failed — so stale data is never presented as if it were fresh.
 */
export function RefreshErrorBanner({ onRetry }: { onRetry: () => void }) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  return (
    <TouchableOpacity activeOpacity={ActiveOpacity} onPress={onRetry} style={styles.banner} accessibilityRole="button">
      <Text style={styles.bannerText}>Couldn’t refresh. Showing saved data. Tap to retry.</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    banner: {
      marginHorizontal: 18,
      marginBottom: 12,
      minHeight: HitTarget,
      justifyContent: 'center',
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: colors.error,
      backgroundColor: `${colors.error}14`,
    },
    bannerText: {
      ...type.caption,
      color: colors.error,
    },
    container: {
      marginHorizontal: 18,
      marginTop: 24,
      paddingVertical: 32,
      paddingHorizontal: 20,
      borderRadius: 18,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.hairline,
      alignItems: 'center',
      gap: 10,
    },
    title: {
      ...type.title3,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    body: {
      ...type.subheadline,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    retry: {
      marginTop: 6,
      minHeight: HitTarget,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 22,
      paddingVertical: 11,
      borderRadius: Radius.md,
      backgroundColor: colors.primary,
    },
    retryText: {
      ...type.captionBold,
      color: colors.background,
      // GOO-446: 0.4 merged into the subtle (0.3) track — deliberate sub-pixel change.
      letterSpacing: Tracking.subtle,
    },
  });
