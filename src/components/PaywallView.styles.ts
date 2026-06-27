import { StyleSheet } from 'react-native';
import { Typography } from '../design-tokens/typography';
import type { useTheme } from '../theme/ThemeContext';

export const makeStyles = (colors: ReturnType<typeof useTheme>['colors']) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.background },
    header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 24, paddingVertical: 12 },
    closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
    closeIcon: { fontSize: 16, color: colors.textSecondary },
    restoreBtn: { paddingHorizontal: 12, paddingVertical: 6 },
    restoreText: { ...Typography.captionBold, color: colors.primary },
    body: { flex: 1 },
    bodyContent: { padding: 24, paddingBottom: 60 },
    featureList: { marginTop: 32, gap: 12 },
    productList: { marginTop: 32, gap: 10 },
  });
