import { StyleSheet } from 'react-native';
import type { useTheme } from '../theme/ThemeContext';
import { HitTarget, Spacing } from '../design-tokens/spacing';

export const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.xxl, paddingVertical: Spacing.md },
    headerSpacer: { flex: 1 },
    closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    restoreBtn: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs },
    restoreNotice: { paddingHorizontal: Spacing.xxl },
    retryBtn: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs, minHeight: HitTarget, alignItems: 'center', justifyContent: 'center' },
    restoreText: { ...type.captionBold, color: colors.primary },
    body: { flex: 1 },
    bodyContent: { padding: Spacing.xxl },
    reveal: { marginBottom: Spacing.xxxl, gap: Spacing.sm },
    revealText: { color: colors.textPrimary },
    revealQuestion: { color: colors.textPrimary, fontStyle: 'italic' },
    revealStays: { marginTop: Spacing.xs, color: colors.textSecondary },
    subheadline: { marginTop: Spacing.sm, color: colors.textSecondary, fontStyle: 'normal' },
    featureList: { marginTop: Spacing.xxxl, gap: Spacing.md },
    productList: { marginTop: Spacing.xxxl, gap: Spacing.md },
    inlineError: { marginTop: Spacing.md },
    unavailable: { marginTop: Spacing.xxxl, textAlign: 'center', color: colors.textMuted },
    retryBlock: { marginTop: Spacing.xxxl, alignItems: 'center', gap: Spacing.md },
    centeredCaption: { textAlign: 'center', color: colors.textMuted },
    terms: { marginTop: Spacing.xxl, textAlign: 'center', color: colors.textMuted },
    links: { flexDirection: 'row', justifyContent: 'center', gap: Spacing.xl, marginTop: Spacing.md },
    linkText: { color: colors.textSecondary, textDecorationLine: 'underline' },
  });
