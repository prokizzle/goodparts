import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { SkeletonCards } from './Skeleton';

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
}: CollectionStateViewProps) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  if (isLoading) {
    return <SkeletonCards style={styles.skeletons} />;
  }

  if (error) {
    return (
      <View style={styles.container}>
        <Text style={styles.title}>Couldn’t load your data</Text>
        <Text style={styles.body}>Check your connection and try again.</Text>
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
