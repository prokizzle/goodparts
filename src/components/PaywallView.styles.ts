import { StyleSheet } from 'react-native';
import type { useTheme } from '../theme/ThemeContext';
import { HitTarget } from '../design-tokens/spacing';

export const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 12 },
    closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    restoreBtn: { paddingHorizontal: 12, paddingVertical: 6 },
    retryBtn: { paddingHorizontal: 12, paddingVertical: 6, minHeight: HitTarget, alignItems: 'center', justifyContent: 'center' },
    restoreText: { ...type.captionBold, color: colors.primary },
    body: { flex: 1 },
    bodyContent: { padding: 24, paddingBottom: 60 },
    featureList: { marginTop: 32, gap: 12 },
    productList: { marginTop: 32, gap: 10 },
  });
