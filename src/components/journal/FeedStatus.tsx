import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { InlineError } from '../primitives';

/** History's offline line: entries already loaded stay visible, and its infinite scroll pauses
 *  until the connection returns. */
export const HISTORY_OFFLINE_MESSAGE = "You're offline. Reconnect to load more entries.";

/** Home's offline line. Home shows a few entries and never pages, so there is nothing more to
 *  load; what reconnecting brings is prompts reloading, held takes sending and entries finishing. */
export const HOME_OFFLINE_MESSAGE = "You're offline. Your journal will catch up when you reconnect.";

/** Shown while the device is offline, with what being offline means on this screen. */
export function OfflineBanner({ message }: { message: string }) {
  const { colors, type } = useTheme();
  return (
    <View style={[styles.banner, { backgroundColor: colors.surfaceDeep }]}>
      {/* textPrimary: textSecondary measured 3.92:1 on light surfaceDeep (goodparts-0i1). */}
      <Text style={[type.footnote, styles.bannerText, { color: colors.textPrimary }]}>{message}</Text>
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
  // DM Sans through the token; a bare fontSize rendered in the system font (DS-02).
  bannerText: { textAlign: 'center' },
  footer: { alignItems: 'center', paddingVertical: Spacing.xl, paddingHorizontal: Spacing.xl, gap: Spacing.sm },
  footerError: { alignSelf: 'stretch' },
});
