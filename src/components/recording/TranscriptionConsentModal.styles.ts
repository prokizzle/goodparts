import { StyleSheet } from 'react-native';
import { HitTarget, Radius, Spacing } from '../../design-tokens/spacing';
import { FontFamilies } from '../../design-tokens/typography';
import { useTheme } from '../../theme/ThemeContext';

type Colors = ReturnType<typeof useTheme>['colors'];

export const makeStyles = (colors: Colors) =>
  StyleSheet.create({
    backdrop: {
      flex: 1,
      // GOO-442: the shared scrim token.
      backgroundColor: colors.scrim,
      alignItems: 'center',
      justifyContent: 'center',
      padding: Spacing.xxl,
    },
    // The ScrollView's own `style`: sizing and fill only. Padding belongs on the content
    // container below — on a ScrollView, `style` padding applies to the outer scroll
    // viewport, not the scrollable content, and would render the card with no internal
    // spacing.
    card: {
      width: '100%',
      maxHeight: '90%',
      maxWidth: 420,
      // A ScrollView defaults to flexGrow 1, which stretched the card to maxHeight with empty space.
      // 0 makes it hug its content; maxHeight still caps it, and it scrolls past that.
      flexGrow: 0,
      borderRadius: Radius.xxl,
      // GOO-442: the one modal-panel fill — in dark this is a visible lift
      // above the card, which the scrim alone cannot provide.
      backgroundColor: colors.surfaceOverlay,
    },
    // The ScrollView's `contentContainerStyle`: padding lives here so it applies to the
    // scrollable content itself.
    cardContent: {
      padding: Spacing.xxl,
    },
    // The disclosure's own text styles live with CloudDisclosureNotice; here only its spacing.
    notice: { marginBottom: Spacing.lg },
    primaryBtn: {
      height: 52,
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    primaryText: { fontFamily: FontFamilies.sansBold, fontSize: 15, fontWeight: '700' },
    secondaryBtn: {
      minHeight: HitTarget,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: Spacing.sm,
    },
    secondaryText: { fontFamily: FontFamilies.sansBold, fontSize: 14, fontWeight: '600' },
  });
