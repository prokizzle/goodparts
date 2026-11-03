import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { SkeletonCards } from './Skeleton';
import { useAnnounceError } from '../../hooks/useAnnounceError';

const LOAD_FAILED_TITLE = 'Couldn’t load your data';
const LOAD_FAILED_BODY = 'Check your connection and try again.';
const REFRESH_FAILED = 'Couldn’t refresh. Showing saved data. Tap to retry.';

interface CollectionStateViewProps {
  isLoading: boolean;
  error: string | null;
  emptyText: string;
  /** Empty state only: a secondary line under the text, such as progress counts (GOO-1007). */
  detailText?: string;
  onRetry: () => void;
  /** Empty state only: one primary button. Rendered only when both are given. */
  actionLabel?: string;
  onAction?: () => void;
  /** Whether the screen is in view (useIsFocused). Tabs stay mounted, and one store error fails
   *  them all; only the screen in view speaks a load error, and a tab that failed out of view
   *  speaks it when opened. Defaults to true. */
  focused?: boolean;
}

/**
 * The body a list screen renders when it has no live items: skeleton cards
 * while loading, a retryable error, or a genuine empty state (optionally with
 * one primary action). Never substitutes demo data.
 */
export function CollectionStateView({
  isLoading,
  error,
  emptyText,
  detailText,
  onRetry,
  actionLabel,
  onAction,
  focused = true,
}: CollectionStateViewProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  // A failed load replaces the skeleton, which VoiceOver does not notice on its own; it is
  // spoken once per failure, and the container's live region carries it on Android (goodparts-rmr).
  useAnnounceError(focused && !isLoading && error ? `${LOAD_FAILED_TITLE}. ${LOAD_FAILED_BODY}` : null);
  if (isLoading) {
    return <SkeletonCards style={styles.skeletons} />;
  }

  if (error) {
    return (
      <View style={styles.container} accessibilityLiveRegion="polite">
        <Text accessibilityRole="header" style={styles.title}>
          {LOAD_FAILED_TITLE}
        </Text>
        <Text style={styles.body}>{LOAD_FAILED_BODY}</Text>
        <TouchableOpacity activeOpacity={ActiveOpacity} onPress={onRetry} style={styles.button} accessibilityRole="button">
          <Text style={styles.buttonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.body}>{emptyText}</Text>
      {detailText ? <Text testID="collection-empty-detail" style={styles.detail}>{detailText}</Text> : null}
      {actionLabel && onAction ? (
        <TouchableOpacity activeOpacity={ActiveOpacity} onPress={onAction} style={styles.button} accessibilityRole="button">
          <Text style={styles.buttonText}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

/**
 * Non-blocking banner shown above an already-populated list when a background
 * refresh failed — so stale data is never presented as if it were fresh.
 */
export function RefreshErrorBanner({
  onRetry,
  focused = true,
}: {
  onRetry: () => void;
  /** As CollectionStateView's: only the tab in view speaks, and a hidden tab speaks when opened. */
  focused?: boolean;
}) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  useAnnounceError(focused ? REFRESH_FAILED : null);
  return (
    <TouchableOpacity
      activeOpacity={ActiveOpacity}
      onPress={onRetry}
      style={styles.banner}
      accessibilityRole="button"
      accessibilityLiveRegion="polite"
    >
      <Text style={styles.bannerText}>{REFRESH_FAILED}</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    banner: {
      marginHorizontal: Spacing.screenHorizontal,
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
      // `error` is 3.4:1 on its own tint in light; errorText clears AA there.
      color: colors.errorText,
    },
    skeletons: {
      marginHorizontal: Spacing.screenHorizontal,
      marginTop: 24,
    },
    container: {
      marginHorizontal: Spacing.screenHorizontal,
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
    detail: {
      ...type.caption,
      color: colors.textSecondary,
      textAlign: 'center',
      fontVariant: ['tabular-nums'],
    },
    button: {
      marginTop: 6,
      minHeight: HitTarget,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 22,
      paddingVertical: 11,
      borderRadius: Radius.md,
      backgroundColor: colors.primary,
    },
    buttonText: {
      // GOO-446: 0.4 merged into the subtle (0.3) track — deliberate sub-pixel change.
      ...type.captionBoldTracked,
      // The on-fill ink: `background` happened to work on light primary but is
      // the wrong role (and the dark-mode pairing is only guaranteed for this).
      color: colors.textOnPrimary,
    },
  });
