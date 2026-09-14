import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { InlineError } from '../primitives';

/** Shown in the feed header while the device is offline — entries already loaded
 *  stay visible; infinite scroll pauses until the connection returns. */
export function OfflineBanner() {
  const { colors } = useTheme();
  return (
    <View style={[styles.banner, { backgroundColor: colors.surfaceDeep }]}>
      <Text style={[styles.bannerText, { color: colors.textSecondary }]}>
        {"You're offline. Reconnect to load more entries."}
      </Text>
    </View>
  );
}

interface FeedFooterProps {
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}

/** Feed footer: a spinner while a page loads, or an inline error with Retry if the
 *  last page failed (existing entries stay on screen either way). The spinner stays:
 *  the next page's size is unknown, so there is no known shape to skeleton. */
export function FeedFooter({ loading, error, onRetry }: FeedFooterProps) {
  const { colors } = useTheme();
  if (loading) {
    return (
      <View style={styles.footer}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }
  if (error) {
    return (
      <View style={styles.footer}>
        <InlineError message={error} onRetry={onRetry} style={styles.footerError} />
      </View>
    );
  }
  return null;
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: Spacing.xl,
    marginBottom: Spacing.sm,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.md,
    borderRadius: Radius.md,
  },
  bannerText: { fontSize: 13, textAlign: 'center' },
  footer: { alignItems: 'center', paddingVertical: Spacing.xl, paddingHorizontal: Spacing.xl, gap: Spacing.sm },
  footerError: { alignSelf: 'stretch' },
});
