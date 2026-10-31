import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Radius, Spacing } from '../../design-tokens/spacing';
import { useTheme } from '../../theme/ThemeContext';
import { packageTypeLabel, ctaLabel } from '../paywallCopy';

interface Props {
  identifier: string;
  packageType?: string;
  priceString: string;
  /** e.g. "About $2.92 a month". Omitted where it would only restate the price. */
  priceDetail?: string | null;
  /**
   * Exactly one card should set this. Carried entirely by border weight and
   * button fill — no badge word: "Most popular" would be fabricated social proof
   * pre-launch, and "Best value" argues in a register this brand avoids.
   */
  recommended?: boolean;
  /**
   * The iOS free-trial line, e.g. "3-day free trial, then $34.99/year" (goodparts-7sf). Set only on
   * the plan the store will apply the trial to; it also turns the CTA into "Start free trial".
   */
  trialLine?: string | null;
  purchasing: boolean;
  onPress: () => void;
}

export function PaywallCTAButton({
  identifier,
  packageType,
  priceString,
  priceDetail,
  recommended = false,
  trialLine = null,
  purchasing,
  onPress,
}: Props) {
  const { colors, type } = useTheme();
  const styles = makeStyles(colors, type);
  const typeKey = packageType ?? identifier;
  const label = packageTypeLabel(typeKey);

  return (
    <TouchableOpacity
      style={[styles.card, recommended && styles.cardRecommended]}
      onPress={onPress}
      disabled={purchasing}
      activeOpacity={0.7}
      accessibilityRole="button"
      // Deliberately NO accessibilityLabel. TouchableOpacity is accessible by
      // default, so the label is derived from the child Text nodes — plan,
      // price, per-month detail, and the CTA verb. An explicit label overrides
      // that and silently drops whatever it omits; the one written here left out
      // "Subscribe" / "Get Lifetime", so the control announced its price but
      // never its action. Deriving it also cannot drift as the card gains rows.
    >
      <View style={styles.left}>
        <Text style={styles.title}>{label}</Text>
        <Text style={styles.price}>{priceString}</Text>
        {priceDetail ? <Text style={styles.priceDetail}>{priceDetail}</Text> : null}
        {trialLine ? <Text style={styles.priceDetail}>{trialLine}</Text> : null}
      </View>
      <View style={[styles.btn, recommended ? styles.btnPrimary : styles.btnOutline]}>
        <Text style={[styles.btnText, !recommended && styles.btnTextOutline]}>
          {purchasing ? '...' : ctaLabel(typeKey, trialLine !== null)}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

const makeStyles = (
  colors: ReturnType<typeof useTheme>['colors'],
  type: ReturnType<typeof useTheme>['type'],
) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceCard,
      borderRadius: Radius.lg,
      padding: Spacing.lg,
      borderWidth: 0.5,
      borderColor: colors.hairline,
      gap: Spacing.md,
    },
    left: {
      flex: 1,
    },
    title: {
      ...type.headline,
      color: colors.textPrimary,
    },
    // Prices compare across stacked cards — tabular figures keep the digits aligned.
    price: {
      ...type.body,
      color: colors.textSecondary,
      marginTop: 2,
      fontVariant: ['tabular-nums'],
    },
    priceDetail: {
      ...type.caption,
      color: colors.textMuted,
      marginTop: 2,
      fontVariant: ['tabular-nums'],
    },
    // The recommended card is distinguished by border weight alone. Deliberately
    // no accent background: the sheet is read by someone who was just stopped
    // mid-thought, and a highlighted panel reads as a sales device.
    cardRecommended: {
      borderWidth: 1.5,
      borderColor: colors.primary,
    },
    btn: {
      paddingHorizontal: Spacing.xl,
      paddingVertical: Spacing.md,
      borderRadius: Radius.pill,
    },
    btnPrimary: {
      backgroundColor: colors.primary,
    },
    // The non-recommended plans stay fully available — outlined, not disabled.
    // The hierarchy is about supplying a default, not about steering people away
    // from the plan they came for.
    btnOutline: {
      backgroundColor: 'transparent',
      borderWidth: 0.5,
      borderColor: colors.hairline,
    },
    btnText: {
      fontFamily: type.headline.fontFamily,
      fontSize: 14,
      fontWeight: '700',
      // textOnPrimary, not white: ColorsDark.primary is a light sage (#a8b5a0),
      // so raw white lands at 2.15:1 — below even the 3:1 large-text floor, on
      // the one CTA this sheet steers people toward. The token flips to #1a1e18
      // in dark (7.87:1) and is #ffffff in light, so light mode is unchanged.
      color: colors.textOnPrimary,
    },
    btnTextOutline: {
      color: colors.textPrimary,
    },
  });
