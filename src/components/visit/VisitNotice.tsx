import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { HitTarget, Spacing } from '../../design-tokens/spacing';
import { Typography } from '../../design-tokens/typography';
import { ActiveOpacity } from '../../design-tokens/interaction';
import { GoodPartsIcon } from '../GoodPartsIcon';
import { InlineError, SkeletonCards, SkeletonRows } from '../primitives';
import { VISIT_COPY } from './visitCopy';

/** The Visit screen's way out: the prompt screen's Back chevron. */
export function VisitBack({ onPress }: { onPress: () => void }) {
  const { colors, type } = useTheme();
  return (
    <TouchableOpacity
      activeOpacity={ActiveOpacity}
      onPress={onPress}
      style={styles.back}
      accessibilityRole="button"
      accessibilityLabel={VISIT_COPY.back}
    >
      <GoodPartsIcon name="chevronLeft" size={15} color={colors.textSecondary} />
      <Text style={[type.subheadline, styles.backText, { color: colors.textSecondary }]}>{VISIT_COPY.back}</Text>
    </TouchableOpacity>
  );
}

export type VisitNoticeBody =
  | { kind: 'loading' }
  | { kind: 'error'; message: string; onRetry: () => void }
  | { kind: 'message'; message: string };

/**
 * The Visit screen when there is no Visit to offer (GOO-609): the part is still loading, failed
 * to load or is gone, as part detail shows those, or Visits are not available for it. Back is the
 * only action.
 */
export function VisitNotice({ body, onBack }: { body: VisitNoticeBody; onBack: () => void }) {
  const { colors, type } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top + Spacing.sm }]}>
      <VisitBack onPress={onBack} />
      {body.kind === 'loading' ? (
        <View style={styles.loading}>
          <SkeletonRows count={1} />
          <SkeletonCards count={1} />
        </View>
      ) : body.kind === 'error' ? (
        <InlineError message={body.message} onRetry={body.onRetry} style={styles.message} />
      ) : (
        <Text style={[type.title2, styles.message]}>{body.message}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: Spacing.screenHorizontal },
  back: {
    minHeight: HitTarget,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    justifyContent: 'center',
    paddingRight: Spacing.md,
    alignSelf: 'flex-start',
  },
  // The headline face at the themed subheadline size, so it follows the in-app text size.
  backText: { fontFamily: Typography.headline.fontFamily },
  loading: { marginTop: Spacing.xxxl, gap: Spacing.lg },
  message: { marginTop: Spacing.xxl },
});
