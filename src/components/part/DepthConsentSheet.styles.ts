import { StyleSheet } from 'react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import type { useTheme } from '../../theme/ThemeContext';

type Colors = ReturnType<typeof useTheme>['colors'];

/** The transcription consent panel's shape (TranscriptionConsentModal.styles), for one consent language. */
export const makeSheetStyles = (colors: Colors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: colors.scrim,
      alignItems: 'center',
      justifyContent: 'center',
      padding: Spacing.xxl,
    },
    card: {
      width: '100%',
      maxHeight: '90%',
      maxWidth: 420,
      // A ScrollView defaults to flexGrow 1, which stretched the card to maxHeight with empty space.
      // 0 makes it hug its content; maxHeight still caps it, and it scrolls past that.
      flexGrow: 0,
      borderRadius: Radius.xxl,
      backgroundColor: colors.surfaceOverlay,
    },
    cardContent: { padding: Spacing.xxl },
    title: { marginBottom: Spacing.sm, color: colors.textPrimary },
    body: { marginBottom: Spacing.md, color: colors.textSecondary },
    stance: { marginBottom: Spacing.xxl, color: colors.textMuted },
    primaryBtn: {
      minHeight: Math.max(HitTarget, 52),
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.primary,
    },
    primaryText: { fontFamily: FontFamilies.sansBold, fontSize: 15, fontWeight: '700', color: colors.textOnPrimary },
    secondaryBtn: {
      minHeight: HitTarget,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: Spacing.sm,
    },
    secondaryText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600', color: colors.textSecondary },
  });
