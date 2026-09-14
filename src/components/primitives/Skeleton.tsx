import { StyleSheet, View, type DimensionValue, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { LOADING_REGION_A11Y, skeletonLineWidth } from './skeletonLayout';

interface SkeletonProps {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}

/**
 * A static placeholder block in the theme's `surface` fill — visible on the
 * canvas and on cards in both palettes. Deliberately not animated: a shimmer is
 * a looping animation Reduce Motion users would need gated, and a still block
 * already says "content goes here". Hidden from screen readers; the container
 * that owns the loading region announces it (LOADING_REGION_A11Y).
 */
export function Skeleton({ width = '100%', height = 12, radius = Radius.xs, style }: SkeletonProps) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[{ width, height, borderRadius: radius, backgroundColor: colors.surface }, style]}
    />
  );
}

/** A card-shaped placeholder: a title bar over `lines` text lines. Visual only —
 *  wrap several in a LOADING_REGION_A11Y container, or use SkeletonCards. */
export function SkeletonCard({ lines = 3, style }: { lines?: number; style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return (
    <View style={[styles.card, { backgroundColor: colors.surfaceCard, borderColor: colors.hairline }, style]}>
      <Skeleton width="45%" height={16} />
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} width={skeletonLineWidth(i, lines)} />
      ))}
    </View>
  );
}

/** `count` SkeletonCards announced once as a loading region. */
export function SkeletonCards({
  count = 3,
  lines = 3,
  style,
}: {
  count?: number;
  lines?: number;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View {...LOADING_REGION_A11Y} style={[styles.stack, style]}>
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} lines={lines} />
      ))}
    </View>
  );
}

/** `count` list rows (leading avatar + two lines), announced once as a loading region. */
export function SkeletonRows({ count = 3, style }: { count?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View {...LOADING_REGION_A11Y} style={[styles.stack, style]}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={styles.row}>
          <Skeleton width={36} height={36} radius={Radius.full} />
          <View style={styles.rowText}>
            <Skeleton width="55%" height={14} />
            <Skeleton width="80%" />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: Spacing.cardPadding,
    borderRadius: Radius.lg,
    borderWidth: 1,
    gap: Spacing.sm,
  },
  stack: { gap: Spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  rowText: { flex: 1, gap: Spacing.sm },
});
