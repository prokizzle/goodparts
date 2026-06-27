import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Typography } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';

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
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  if (isLoading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator color={colors.accent} />
        <Text style={styles.body}>Loading…</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Couldn’t load your data</Text>
        <Text style={styles.body}>Check your connection and try again.</Text>
        <TouchableOpacity onPress={onRetry} style={styles.retry} accessibilityRole="button">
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
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <TouchableOpacity onPress={onRetry} style={styles.banner} accessibilityRole="button">
      <Text style={styles.bannerText}>Couldn’t refresh — showing saved data. Tap to retry.</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    banner: {
      marginHorizontal: 18,
      marginBottom: 12,
      paddingVertical: 10,
      paddingHorizontal: 14,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.error,
      backgroundColor: `${colors.error}14`,
    },
    bannerText: {
      ...Typography.caption,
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
      ...Typography.title2,
      fontSize: 18,
      color: colors.textPrimary,
      textAlign: 'center',
    },
    body: {
      ...Typography.subheadline,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    retry: {
      marginTop: 6,
      paddingHorizontal: 22,
      paddingVertical: 11,
      borderRadius: 12,
      backgroundColor: colors.primary,
    },
    retryText: {
      ...Typography.captionBold,
      color: colors.background,
      letterSpacing: 0.4,
    },
  });
