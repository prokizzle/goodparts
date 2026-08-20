import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { hitSlopToReach } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';
import { ActiveOpacity } from '../../design-tokens/interaction';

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

/** Feed footer: a spinner while a page loads, or a retry affordance if the last
 *  page failed (existing entries stay on screen either way). */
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
        <Text style={[styles.errorText, { color: colors.textSecondary }]}>{error}</Text>
        <TouchableOpacity activeOpacity={ActiveOpacity} onPress={onRetry} accessibilityRole="button" hitSlop={RETRY_SLOP}>
          <Text style={[styles.retry, { color: colors.primary }]}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }
  return null;
}

// GOO-439: the flat 8pt slop only reached ~34pt; compute the 44 floor instead.
const RETRY_SLOP = hitSlopToReach(40, 18);

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: 20,
    marginBottom: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  bannerText: { fontSize: 13, textAlign: 'center' },
  footer: { alignItems: 'center', paddingVertical: 18, gap: 8 },
  errorText: { fontSize: 13 },
  retry: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '700' },
});
